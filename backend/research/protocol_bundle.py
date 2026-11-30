"""Request-scoped, bounded-memory protocol ZIP. Original research rows are never changed."""
import copy
import hashlib
import json
import tempfile
import zipfile
from pathlib import Path
from sqlalchemy import select
from .database import Record, now
from .exports import schedule_window_rows
from .targets import target_info
from .mlab_usage import trip_usage

GROUPS = ('icmp_primary','icmp_control','udp','tcp_primary','tcp_control','traceroute','cdn','resolver','mlab')

def group_for(raw, suite):
    kind = raw.get('type')
    if kind in ('icmp_burst','icmp_rtt','tcp_connect'):
        role = target_info(raw, suite)['targetRole']
        prefix = 'tcp' if kind == 'tcp_connect' else 'icmp'
        return prefix + ('_control' if role == 'fixed_control' else '_primary' if role == 'primary' else '_unclassified')
    return {'udp_echo':'udp','traceroute':'traceroute','cdn_fetch':'cdn','dns_resolver':'resolver',
            'ndt7_download':'mlab','ndt7_upload':'mlab'}.get(kind,'additional_measurements')

def quota_view(events):
    snapshots = []
    for event in events:
        d = event.get('details') or {}
        ledger = d.get('ledger') if event.get('kind') == 'mlab_frequency_snapshot' else d.get('frequencyLedger')
        if isinstance(ledger,dict):
            snapshots.append({'eventId':event.get('id'),'timestamp':event.get('timestamp'),'ledger':ledger})
    snapshots.sort(key=lambda s: (s['ledger'].get('capturedAt',0),s['eventId'] or ''))
    return {'available':bool(snapshots),'latest':snapshots[-1] if snapshots else None,'snapshots':snapshots}

def stream_bundle(db, trip, receipt, sessions, include_raw=False):
    suite = trip.raw.get('suiteConfig') or {}
    prefix = 'trip-' + trip.id + '/'
    with tempfile.TemporaryDirectory(prefix='skymeasure-export-') as temporary:
        root = Path(temporary)
        handles, stats = {}, {}
        def open_file(name, meaning):
            if name not in handles:
                p = root / name; p.parent.mkdir(parents=True,exist_ok=True)
                handles[name] = p.open('wb')
                stats[name] = {'sha':hashlib.sha256(),'rows':0,'bytes':0,'meaning':meaning}
        def write(name, value, meaning='One source record per line'):
            open_file(name,meaning)
            data = (json.dumps(value,ensure_ascii=False,allow_nan=False,sort_keys=True,separators=(',',':'))+'\n').encode()
            handles[name].write(data); s=stats[name];s['sha'].update(data);s['bytes']+=len(data);s['rows']+=1
        for group in GROUPS:open_file(group+'.jsonl','One measurement with nested observations per line')
        for name in ('events.jsonl','snapshots.jsonl'):open_file(name,'One source record per line')
        events, segment_rows = [], []
        counts = {}
        try:
            for ordinal,session in sessions:
                segment = {'index':ordinal,'sessionId':session.id,'session':session.raw,'manifest':session.manifest,
                           'receivedAt':session.received_at,'completedAt':session.completed_at,'sessionRecords':[]}
                query=select(Record).where(Record.session_id==session.id).order_by(Record.timestamp,Record.id)
                for record in db.scalars(query.execution_options(yield_per=200)):
                    counts[record.kind] = counts.get(record.kind,0)+1
                    envelope={'type':record.kind,'id':record.id,'version':record.version,'sessionId':record.session_id}
                    raw=record.raw
                    if record.kind=='session':
                        segment['sessionRecords'].append({**envelope,'payload':raw});continue
                    if record.kind=='event':
                        if raw.get('kind','').startswith('round_') or raw.get('kind')=='mlab_frequency_snapshot':events.append(raw)
                        write('events.jsonl',{**envelope,'payload':raw});continue
                    if record.kind=='snapshot':write('snapshots.jsonl',{**envelope,'payload':raw});continue
                    if record.kind!='measurement':write('additional_records.jsonl',{**envelope,'payload':raw});continue
                    group=group_for(raw,suite)
                    payload=copy.deepcopy(raw); refs=[]
                    def separate(obj, pointer):
                        if not isinstance(obj,dict) or not isinstance(obj.get('raw'),dict):return
                        original=obj.pop('raw'); location=pointer+'/raw'
                        raw_id=hashlib.sha256((record.session_id+':'+record.id+':'+str(record.version)+':'+location).encode()).hexdigest()
                        ref={'rawId':raw_id,'path':location,'file':'raw/'+group+'.jsonl','included':include_raw,
                             'library':original.get('library'),'version':original.get('version'),'source':original.get('source')}
                        refs.append(ref)
                        if include_raw:write(ref['file'],{**envelope,'rawId':raw_id,'path':location,'raw':original},'One raw object; join through rawId and JSON pointer')
                    separate(payload,'')
                    for family in ('details','route'):
                        for key in ('samples','baselineSamples'):
                            values=(payload.get(family)or{}).get(key,[])
                            if isinstance(values,list):
                                for i,sample in enumerate(values):separate(sample,f'/{family}/{key}/{i}')
                    write(group+'.jsonl',{**envelope,'target':target_info(raw,suite),'payload':payload,'rawReferences':refs},'One measurement with nested observations per line')
                segment_rows.append(segment)
            quota=quota_view(events)
            write('windows.json',{'roundPlans':[e['details']for e in events if e.get('kind')=='round_plan'],
                                 'windows':schedule_window_rows(events),'quotaDecisions':quota['snapshots']},'All recorded round plans, window decisions and ledger snapshots')
            files=[{'path':name,'sha256':s['sha'].hexdigest(),'bytes':s['bytes'],'rows':s['rows'],'rowMeaning':s['meaning']}for name,s in sorted(stats.items())]
            manifest={'bundleFormatVersion':1,'generatedAt':now(),'trip':{**trip.raw,'id':trip.id},'configuration':suite,
                'configHash':trip.raw.get('configHash'),'receipt':receipt,'segments':segment_rows,'recordCounts':counts,
                'mlabUsage':trip_usage(db,trip.id),'mlabQuota':quota,'includeRaw':include_raw,'files':files,
                'format':{'jsonl':'UTF-8 JSON, one envelope per line. Original fields are inside payload; null and zero remain distinct.',
                    'observations':'Each measurement retains its nested probes, baselines and route hops.',
                    'rawReferences':'path is a JSON pointer relative to payload. Optional raw objects join by rawId; omitted sidecars have included=false.',
                    'timestamps':'Original clock domains and decimal nanosecond strings are preserved.',
                    'hashes':'SHA-256 of exact uncompressed file bytes; manifest.json is excluded from its own file list.',
                    'partial':'Receipt describes only received evidence at export snapshot time.',
                    'units':'Original unit and method fields define values. TCP connection duration is distinct from ICMP RTT.'}}
            for handle in handles.values():handle.close()
            with tempfile.SpooledTemporaryFile(max_size=8*1024*1024,mode='w+b') as output:
                with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=3,allowZip64=True) as archive:
                    for name in sorted(stats):archive.write(root/name,prefix+name)
                    archive.writestr(prefix+'manifest.json',json.dumps(manifest,ensure_ascii=False,allow_nan=False,sort_keys=True,indent=2)+'\n')
                output.seek(0)
                while chunk:=output.read(65536):yield chunk
        finally:
            for handle in handles.values():handle.close()
