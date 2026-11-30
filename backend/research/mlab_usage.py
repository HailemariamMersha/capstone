"""Known application observations, without estimates or wire-traffic claims."""
import math

def usage_summary(measurements):
    sums={'download':0,'upload':0};known={'download':0,'upload':0};count=0;complete=True
    for m in measurements:
        if m.get('type')not in ('ndt7_download','ndt7_upload')or m.get('errorType')=='skipped':continue
        count+=1;direction='download'if m['type']=='ndt7_download'else'upload'
        n=(m.get('reference')or{}).get('clientBytes')
        valid=isinstance(n,(int,float))and not isinstance(n,bool)and math.isfinite(n)and n>=0 and int(n)==n
        if valid:sums[direction]+=int(n);known[direction]+=1
        if not valid or m.get('success')is not True:complete=False
    return {'directionRecords':count,'knownDirections':sum(known.values()),'knownClientPayloadBytes':sum(sums.values()),
            'downloadClientBytes':sums['download']if known['download']else None,
            'uploadClientBytes':sums['upload']if known['upload']else None,
            'accountingComplete':bool(count)and complete,'accounting':'observed_application_payload_only'}

def trip_usages(db,trip_ids):
    from sqlalchemy import select
    from .database import Record,TripSegment
    groups={tid:[]for tid in trip_ids}
    for tid,raw in db.execute(select(TripSegment.trip_id,Record.raw).join(Record,Record.session_id==TripSegment.session_id)
        .where(TripSegment.trip_id.in_(trip_ids),Record.kind=='measurement',Record.protocol.in_(['ndt7_download','ndt7_upload']))):groups[tid].append(raw)
    return {tid:usage_summary(rows)for tid,rows in groups.items()}

def trip_usage(db,trip_id):return trip_usages(db,[trip_id])[trip_id]
