"""Recorded target classification; never guess a hostname from a reply address."""
def target_info(raw, suite=None):
    suite = suite if isinstance(suite,dict) else {}
    light = suite.get('light') if isinstance(suite.get('light'),dict) else {}
    raw_source=raw.get('raw') if isinstance(raw.get('raw'),dict) else {}
    request = raw_source.get('request') if isinstance(raw_source.get('request'),dict) else {}
    host = raw.get('targetHost') or request.get('host')
    role = raw.get('targetRole')
    control = light.get('control') if isinstance(light.get('control'),dict) else {}
    primary = light.get('tcpHost' if raw.get('type') == 'tcp_connect' else 'icmpHost')
    if role not in ('primary', 'fixed_control'):
        if raw.get('targetId') and raw.get('targetId') == control.get('id'):
            role = 'fixed_control'
        elif host and host == primary and host != control.get('host'):
            role = 'primary'
        elif host and host == control.get('host') and host != primary:
            role = 'fixed_control'
        else:
            role = 'unclassified'
    host=host if isinstance(host,str) and host else None
    source = 'recorded' if host else 'unavailable'
    if not host and role != 'unclassified':
        host = control.get('host') if role == 'fixed_control' else primary
        if host: source = 'configuration'
    port = raw.get('targetPort') or (raw.get('details') if isinstance(raw.get('details'),dict) else {}).get('targetPort') or request.get('port')
    if port is None and raw.get('type') == 'tcp_connect':
        port = control.get('tcpPort') if role == 'fixed_control' else light.get('tcpPort') if role == 'primary' else None
    if not isinstance(host,str):host=None;source='unavailable'
    if not isinstance(port,int)or isinstance(port,bool)or not 1<=port<=65535:port=None
    return {'targetRole': role, 'targetHost': host, 'targetPort': port, 'targetSource': source}


def add_target_results(db, trip_ids, result):
    import statistics
    from sqlalchemy import select
    from .database import ResearchTrip, TripSegment, Record, Sample
    from .outcomes import outcome
    configs={t.id:t.raw.get('suiteConfig')or{}for t in db.scalars(select(ResearchTrip).where(ResearchTrip.id.in_(trip_ids)))}
    groups, parents, values = {}, {}, {}
    query=select(TripSegment.trip_id,Record).join(Record,Record.session_id==TripSegment.session_id).where(
        TripSegment.trip_id.in_(trip_ids),Record.kind=='measurement',Record.protocol.in_(['icmp_burst','icmp_rtt','tcp_connect']))
    for tid,r in db.execute(query):
        m=r.raw;target=target_info(m,configs[tid]);key=(tid,r.protocol,target['targetRole'],target['targetHost'],target['targetPort'])
        g=groups.setdefault(key,{'type':r.protocol,**target,'opportunities':0,'attempts':0,'successful':0,'failed':0,'interrupted':0,'skipped':0,
                                'sampleCount':0,'replies':0,'medianMs':None,'timingExcluded':0,'timeouts':0,'capped':0,'incompleteBursts':0,'reached':0})
        state=outcome(m);g['opportunities']+=1;g['attempts']+=state!='skipped';g['successful']+=state=='success';g['failed']+=state=='failure';g['interrupted']+=state=='interrupted';g['skipped']+=state=='skipped'
        g['timeouts']+=m.get('errorType')=='timeout';valid=(m.get('scheduling')or{}).get('timingValid')is not False;g['timingExcluded']+=not valid
        parents[(r.session_id,r.id)]=(key,valid,m)
        values.setdefault(key,[])
    with_samples=set()
    for s in db.scalars(select(Sample).join(TripSegment,TripSegment.session_id==Sample.session_id).where(TripSegment.trip_id.in_(trip_ids),Sample.phase=='probe')):
        parent=parents.get((s.session_id,s.measurement_id))
        if not parent:continue
        key,valid,m=parent;with_samples.add((s.session_id,s.measurement_id));g=groups[key];g['sampleCount']+=1
        if s.rtt_ms is not None and s.rtt_ms>=0:
            g['replies']+=1
            if valid:values[key].append(s.rtt_ms)
    for parent,(key,valid,m)in parents.items():
        if parent not in with_samples and valid and m.get('type')=='tcp_connect' and m.get('success')is True and isinstance(m.get('value'),(int,float)) and not isinstance(m.get('value'),bool) and m['value']>=0:values[key].append(m['value'])
    for tid in trip_ids:result[tid]['targetResults']=[]
    for key,g in groups.items():
        g['medianMs']=statistics.median(values[key])if values[key]else None
        result[key[0]]['targetResults'].append(g)


def filter_expressions(suite):
    from sqlalchemy import case,func,literal
    from .database import Record
    suite=suite if isinstance(suite,dict)else{}
    light=suite.get('light')if isinstance(suite.get('light'),dict)else{}
    control=light.get('control')if isinstance(light.get('control'),dict)else{}
    def string(value):return value if isinstance(value,str)and value else None
    host=func.coalesce(Record.raw['targetHost'].as_string(),Record.raw['raw']['request']['host'].as_string())
    primary=case((Record.protocol=='tcp_connect',literal(string(light.get('tcpHost')))),else_=literal(string(light.get('icmpHost'))))
    control_host=string(control.get('host'));control_id=string(control.get('id'))
    clauses=[(Record.raw['targetRole'].as_string().in_(['primary','fixed_control']),Record.raw['targetRole'].as_string())]
    if control_id:clauses.append((Record.raw['targetId'].as_string()==control_id,'fixed_control'))
    clauses.append(((host==primary)&((primary!=control_host)if control_host else literal(True)),'primary'))
    if control_host:clauses.append(((host==control_host)&((primary!=control_host)|primary.is_(None)),'fixed_control'))
    role=case(*clauses,else_='unclassified')
    effective_host=func.coalesce(host,case((role=='primary',primary),(role=='fixed_control',literal(control_host)),else_=None))
    return role,effective_host
