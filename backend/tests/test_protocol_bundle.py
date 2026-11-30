import hashlib
import io
import json
import zipfile
from sqlalchemy import select
from backend.tests.test_paper_suite import client, auth, paper_trip, experiment, TRIP
from backend.research.database import engine, Record
from sqlalchemy.orm import Session


def upload(client, partial=False):
    assert client.put('/api/v2/trips/'+TRIP,headers=auth(),json=paper_trip()).status_code==200
    sid,manifest,records=experiment();manifest['session']['config'].update(tripId=TRIP,segmentIndex=0)
    records=records[:1]
    for i,(kind,role,host,value)in enumerate([
        ('icmp_burst','primary','google.com',0),('icmp_burst','fixed_control','142.250.190.238',200),
        ('tcp_connect','primary','google.com',20),('tcp_connect','fixed_control','142.250.190.238',250),
        ('udp_echo',None,'192.0.2.5',10),('traceroute',None,'facebook.com',14),
        ('cdn_fetch',None,'cdn.invalid',12),('dns_resolver',None,'test.nextdns.io',None),
        ('ndt7_download',None,'mlab.invalid',None),('ndt7_upload',None,'mlab.invalid',None),
        ('icmp_burst',None,None,1),('future_protocol',None,'future.invalid',1),
    ]):
        rid=f'{1200+i:032x}'
        raw={'id':rid,'sessionId':sid,'type':kind,'targetHost':host,'value':value,'success':not kind.startswith('ndt7'),'unit':'ms',
             'timestamp':'2026-11-30T10:00:00Z','durationMs':1,'future':{'retained':True},
             'raw':{'library':'fixture','version':'1','callbacks':[{'value':{'elapsedNs':'9999999999999999999'}}]},
             'details':{'samples':[{'sequence':0,'rttMs':value,'raw':{'library':'sample','callbacks':[{'value':{'zero':0}}]}},
                                   {'sequence':1,'rttMs':None,'errorType':'timeout'}],
                        'baselineSamples':[{'sequence':0,'rttMs':0}]}}
        if role:raw['targetRole']=role
        if kind=='tcp_connect':raw['details']['targetPort']=443
        if kind.startswith('ndt7'):raw.update(errorType='skipped',errorMessage='QUOTA_COUNT')
        if kind=='traceroute':raw['route']={'reached':True,'samples':[{'hop':1,'rttMs':0},{'hop':2,'rttMs':None}]}
        records.append({'type':'measurement','id':rid,'version':1,'payload':raw})
    for i,kind in enumerate(['round_plan','round_window_admission','mlab_frequency_snapshot']):
        rid=f'{1300+i:032x}'
        details={'roundId':'r:0','window':{'id':'w','startAt':750000,'endAt':840000,'admitted':False,'reason':'QUOTA_COUNT'}}
        if kind=='mlab_frequency_snapshot':details={'ledger':{'ledgerVersion':3,'capturedAt':1796032800000,'entries':[{'observedDownloadBytes':0,'observedUploadBytes':None}]}}
        records.append({'type':'event','id':rid,'version':1,'payload':{'id':rid,'sessionId':sid,'kind':kind,'timestamp':'2026-11-30T10:00:00Z','details':details}})
    rid='e'*32;records.append({'type':'snapshot','id':rid,'version':1,'payload':{'id':rid,'sessionId':sid,'timestamp':'2026-11-30T10:00:00Z','type':'wifi','future':{'x':0}}})
    manifest['expected']=[{k:r[k]for k in('id','type','version')}for r in records]
    assert client.put(f'/api/v2/sessions/{sid}/manifest',headers=auth(),json=manifest).status_code==200
    assert client.post(f'/api/v2/sessions/{sid}/records',headers=auth(),json={'records':records[:-1]if partial else records}).status_code==200
    return sid,records


def bundle(client, raw=False):
    response=client.get(f'/api/v2/research/trips/{TRIP}/export?format=zip&includeRaw={str(raw).lower()}',headers=auth('researcher'))
    assert response.status_code==200 and response.headers['content-type']=='application/zip'
    return zipfile.ZipFile(io.BytesIO(response.content))


def test_bundle_hashes_target_groups_nested_observations_and_optional_raw(client):
    sid,records=upload(client);prefix=f'trip-{TRIP}/'
    with bundle(client)as z:
        names=z.namelist();assert not any('/raw/'in n for n in names)
        manifest=json.loads(z.read(prefix+'manifest.json'))
        assert manifest['recordCounts']=={'session':1,'measurement':12,'event':3,'snapshot':1}
        assert manifest['configHash']==paper_trip()['configHash']
        for f in manifest['files']:
            payload=z.read(prefix+f['path']);assert hashlib.sha256(payload).hexdigest()==f['sha256'];assert len(payload)==f['bytes']
        primary=json.loads(z.read(prefix+'icmp_primary.jsonl'));assert primary['payload']['value']==0
        assert primary['payload']['details']['samples'][1]['rttMs']is None
        assert primary['payload']['details']['baselineSamples'][0]['rttMs']==0
        assert primary['target']['targetHost']=='google.com'
        assert 'raw'not in primary['payload'];assert not primary['rawReferences'][0]['included']
        assert json.loads(z.read(prefix+'tcp_control.jsonl'))['target']['targetPort']==443
        assert len(z.read(prefix+'mlab.jsonl').splitlines())==2
        assert json.loads(z.read(prefix+'traceroute.jsonl'))['payload']['route']['samples'][1]['hop']==2
        assert prefix+'icmp_unclassified.jsonl'in names and prefix+'additional_measurements.jsonl'in names
        windows=json.loads(z.read(prefix+'windows.json'));assert len(windows['roundPlans'])==1 and windows['windows'][0]['admitted']is False
        assert manifest['mlabQuota']['latest']['ledger']['entries'][0]['observedDownloadBytes']==0
    with bundle(client,True)as z:
        row=json.loads(z.read(prefix+'icmp_primary.jsonl'));sidecars={r['rawId']:r for r in map(json.loads,z.read(prefix+'raw/icmp_primary.jsonl').splitlines())}
        parent=sidecars[row['rawReferences'][0]['rawId']];assert parent['raw']['callbacks'][0]['value']['elapsedNs']=='9999999999999999999'
        assert len(row['rawReferences'])==2 and all(r['included']for r in row['rawReferences'])
        assert any(r['path']=='/details/samples/0/raw'for r in sidecars.values())
    original=client.get(f'/api/v2/research/trips/{TRIP}/export',headers=auth('researcher')).json()
    assert original['segments'][0]['measurements'][0]['raw']['callbacks'][0]['value']['elapsedNs']=='9999999999999999999'
    assert original['mlabQuota']['available']


def test_bundle_access_partial_receipt_and_target_filters(client):
    upload(client,partial=True);base=f'/api/v2/research/trips/{TRIP}'
    assert client.get(base+'/export?format=zip').status_code==401
    assert client.get(base+'/export?format=zip',headers=auth()).status_code==403
    with bundle(client)as z:
        m=json.loads(z.read(f'trip-{TRIP}/manifest.json'));assert m['receipt']['uploadComplete']is False
        assert m['recordCounts'].get('snapshot',0)==0
    detail=client.get(base+'/detail',headers=auth('researcher')).json()
    groups=detail['summary']['targetResults'];assert len(groups)==5
    assert next(g for g in groups if g['type']=='icmp_burst'and g['targetRole']=='primary')['medianMs']==0
    assert next(g for g in groups if g['type']=='tcp_connect'and g['targetRole']=='fixed_control')['medianMs']==250
    assert client.get(base+'/evidence?targetRole=fixed_control&targetHost=142.250.190.238',headers=auth('researcher')).json()['total']==2
    samples=client.get(base+'/evidence?layer=samples&targetRole=primary&protocol=tcp_connect',headers=auth('researcher')).json()
    assert samples['total']==3 and all(s['targetHost']=='google.com'for s in samples['items'])


def test_bundle_temporary_files_are_removed_when_download_is_cancelled(client,monkeypatch):
    from pathlib import Path
    from backend.research import protocol_bundle as module
    from backend.research.trip_views import export_snapshot,compact_items,links
    from backend.research.database import ResearchTrip
    upload(client);directories=[];original=module.tempfile.TemporaryDirectory
    def track(*a,**kw):
        value=original(*a,**kw);directories.append(value.name);return value
    monkeypatch.setattr(module.tempfile,'TemporaryDirectory',track)
    with export_snapshot(engine())as db:
        trip=db.get(ResearchTrip,TRIP)
        generator=module.stream_bundle(db,trip,compact_items(db,[trip])[0],links(db,TRIP),True)
        assert next(generator)
        assert all(Path(d).exists()for d in directories)
        generator.close()
    assert directories and all(not Path(d).exists()for d in directories)


def test_previous_v2_policy_and_consent_remain_uploadable(client):
    old=paper_trip();old.update(policyVersion='flight-paper-core-2026-11-29',measurementSuiteVersion='paper-core-v2')
    old.pop('suiteConfig',None);old.pop('configVersion',None);old.pop('configHash',None)
    assert client.put('/api/v2/trips/'+TRIP,headers=auth(),json=old).status_code==200


def test_previous_hourly_consent_remains_valid_only_for_historical_policy():
    import pytest
    from types import SimpleNamespace
    from fastapi import HTTPException
    from backend.research.policies import require_consent, PAPER_POLICY, PAPER_SUITES, PREVIOUS_HOURLY_POLICY, PREVIOUS_HOURLY_CONSENT
    previous = SimpleNamespace(consent_version=PREVIOUS_HOURLY_CONSENT)
    assert PAPER_SUITES[PREVIOUS_HOURLY_POLICY] == 'paper-core-v2'
    require_consent(previous, PREVIOUS_HOURLY_POLICY)
    with pytest.raises(HTTPException) as denied:
        require_consent(previous, PAPER_POLICY)
    assert denied.value.status_code == 403


def test_usage_visibility_distinguishes_unknown_zero_partial_and_skipped():
    from backend.research.mlab_usage import usage_summary
    assert usage_summary([{'type':'ndt7_download','errorType':'skipped'}])['directionRecords']==0
    empty=usage_summary([{'type':'ndt7_download','success':False,'reference':{'clientBytes':None}}])
    assert empty['knownClientPayloadBytes']==0 and empty['downloadClientBytes']is None and not empty['accountingComplete']
    zero=usage_summary([{'type':'ndt7_download','success':True,'reference':{'clientBytes':0}}])
    assert zero['downloadClientBytes']==0 and zero['accountingComplete']
    partial=usage_summary([{'type':'ndt7_download','success':False,'reference':{'clientBytes':5000000000}}])
    assert partial['knownClientPayloadBytes']==5000000000 and not partial['accountingComplete']
    assert usage_summary([{'type':'ndt7_upload','success':True,'reference':{'clientBytes':True}}])['knownDirections']==0
