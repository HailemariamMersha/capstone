import csv
import io
from backend.tests.test_paper_suite import client, auth, experiment, paper_trip, TRIP


def test_configuration_hash_required_and_old_paper_policy_remains_uploadable(client):
    body = paper_trip()
    path = '/api/v2/trips/' + TRIP
    assert client.put(path, headers=auth(), json={**body, 'configHash': '0'*64}).status_code == 422
    assert client.put(path, headers=auth(), json=body).status_code == 200
    old = {k:v for k,v in paper_trip().items() if k not in ('suiteConfig','configVersion','configHash')}
    old.update(policyVersion='flight-paper-core-2026-11-25', measurementSuiteVersion='paper-core-v1')
    assert client.put('/api/v2/trips/'+'d'*32, headers=auth(), json=old).status_code == 200


def test_window_csv_authorization_exclusions_and_separate_target_medians(client):
    assert client.put('/api/v2/trips/'+TRIP, headers=auth(), json=paper_trip()).status_code == 200
    sid, manifest, records = experiment()
    manifest['session']['config'].update(tripId=TRIP, segmentIndex=0)
    records = records[:1]
    for i,(role,value) in enumerate([('primary',10),('primary',20),('fixed_control',200),('fixed_control',240)]):
        rid=f'{800+i:032x}'
        records.append({'type':'measurement','id':rid,'version':1,'payload':{
            'id':rid,'sessionId':sid,'timestamp':'2026-11-28T12:00:00Z','type':'icmp_burst','targetRole':role,
            'value':value,'success':True,'unit':'ms','durationMs':1,
            'details':{'samples':[{'sequence':0,'rttMs':value,'errorType':None,'timestamp':'2026-11-28T12:00:00Z'}]},
        }})
    rid=f'{810:032x}'
    records.append({'type':'measurement','id':rid,'version':1,'payload':{'id':rid,'sessionId':sid,
                    'timestamp':'2026-11-28T12:00:00Z','type':'ndt7_download','value':None,'success':False,
                    'errorType':'skipped','unit':'Mbps','durationMs':0}})
    window={'id':'r:0:mlab','startAt':750000,'endAt':840000,'admitted':True,'reason':'eligible',
            'excluded':{'icmp_burst':2,'udp_echo':1,'tcp_connect':2}}
    for i,(kind,details) in enumerate([
        ('round_window_admission',{'roundId':'r:0','profile':'spread4','window':window}),
        ('round_window_started',{'roundId':'r:0',**window,'startedAt':750000}),
        ('round_window_released',{'roundId':'r:0',**window,'startedAt':750000,'releasedAt':840000,'finished':True}),
        ('probe_skipped',{'type':'tcp_connect','count':3,'reason':'busy_deadline'}),
    ]):
        rid=f'{900+i:032x}'
        records.append({'type':'event','id':rid,'version':1,'payload':{'id':rid,'sessionId':sid,
                        'timestamp':'2026-11-28T12:00:00Z','kind':kind,'details':details}})
    manifest['expected']=[{k:r[k] for k in ('id','type','version')} for r in records]
    assert client.put(f'/api/v2/sessions/{sid}/manifest',headers=auth(),json=manifest).status_code==200
    assert client.post(f'/api/v2/sessions/{sid}/records',headers=auth(),json={'records':records}).status_code==200
    base=f'/api/v2/research/trips/{TRIP}'
    assert client.get(base+'/schedule-windows',headers=auth()).status_code==403
    csv_response=client.get(base+'/schedule-windows',headers=auth('researcher'))
    assert csv_response.status_code==200
    rows=list(csv.DictReader(io.StringIO(csv_response.text)))
    assert len(rows)==1 and rows[0]['status']=='released'
    assert rows[0]['excludedIcmpBursts']=='2'
    detail=client.get(base+'/detail',headers=auth('researcher')).json()
    assert detail['configuration']['configHash']==paper_trip()['configHash']
    assert detail['health']['skippedProbes']==3
    assert detail['health']['plannedExclusions']=={'icmp_burst':2,'udp_echo':1,'tcp_connect':2}
    protocols={r['targetRole']:r for r in detail['summary']['protocols']}
    assert protocols['primary']['medianMs']==15
    assert protocols['fixed_control']['medianMs']==220
    assert detail['summary']['measurements']==5
    assert detail['summary']['failures']==0
    assert next(p for p in detail['summary']['protocols'] if p['type']=='ndt7_download')['skipped']==1
    assert client.get(base+'/evidence?outcome=skipped',headers=auth('researcher')).json()['total']==1


def test_window_projection_is_independent_of_event_order_and_preserves_pending_counts():
    from backend.research.exports import schedule_window_rows
    w={'id':'w','startAt':0,'endAt':90000,'admitted':True,'excluded':{'icmp_burst':2,'udp_echo':1,'tcp_connect':2}}
    events=[{'kind':'round_window_released','details':{**w,'roundId':'r','finished':True,'releasedAt':90001}},
            {'kind':'round_plan','details':{'roundId':'r','profile':'spread4','window':{**w,'admitted':None}}}]
    assert schedule_window_rows(events)[0]['status']=='released'
    assert schedule_window_rows(events[1:])[0]['excludedIcmpBursts'] is None
