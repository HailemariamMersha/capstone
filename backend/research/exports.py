"""Combined rows keep parent and sample meanings separate; raw JSON is lossless."""
import csv
import io
import json
from pathlib import Path
from .outcomes import outcome

DICTIONARY = json.loads((Path(__file__).resolve().parents[2] / "scripts/measurements/columns.json").read_text())
PACKET_COLUMNS = DICTIONARY["combinedPacketProjection"]


def samples(measurement):
    details = measurement.get('details') if isinstance(measurement.get('details'), dict) else {}
    route = measurement.get('route') if isinstance(measurement.get('route'), dict) else {}
    for phase, values in [('probe', details.get('samples', [])),
                          ('baseline', details.get('baselineSamples', [])),
                          ('hop', route.get('samples', []))]:
        if isinstance(values, list):
            for value in values:
                if isinstance(value, dict):
                    yield phase, value
    if measurement.get('type') == 'icmp_rtt' and not details.get('samples'):
        yield 'probe', {'sequence': 0, 'timestamp': measurement.get('timestamp'), 'rttMs': measurement.get('value'), 'ttl': measurement.get('ttl'), 'errorType': measurement.get('errorType')}
    if measurement.get('reference') or measurement.get('speedchecker'):
        for value in (measurement.get('raw') or {}).get('callbacks', []):
            if isinstance(value, dict):
                yield 'reference_callback', value


def flatten(value, prefix=''):
    result = {}
    for key, item in value.items():
        name = prefix + key
        if key == 'gpsDetails' and item is None:
            continue
        if isinstance(item, dict):
            result.update(flatten(item, name + '.'))
        elif isinstance(item, list) and prefix.startswith('measurement.paper.'):
            result[name] = json.dumps(item, separators=(',', ':'))
        elif not isinstance(item, list):
            result[name] = item
    return result


def packet_fields(packet, prefix):
    if not isinstance(packet, dict):
        return {}
    result = {}
    for column, paths in PACKET_COLUMNS.items():
        for path in paths:
            value = packet
            for key in path.split('.'):
                value = value.get(key) if isinstance(value, dict) else None
            if value is not None:
                result[prefix + column] = value
                break
    return result


def combined_rows(data):
    for measurement in data['measurements']:
        parent = flatten({k: v for k, v in measurement.items() if k not in ('raw', 'packet', 'details', 'route')}, 'measurement.')
        parent['measurement.outcome'] = outcome(measurement)
        parent['measurement.interruptionReason'] = measurement.get('interruptionReason')
        config = data['session'].get('config') or {}
        if config.get('tripId'):
            parent.update(flatten({k: config[k] for k in ('tripId', 'segmentIndex', 'collectionMode', 'flight', 'transferSchedule', 'measurementSuiteVersion', 'configHash', 'configVersion') if k in config}, 'session.'))
            if isinstance(config.get('detectorPolicy'), dict):
                parent['session.detectorPolicyVersion'] = config['detectorPolicy'].get('version')
        trip = data.get('trip') or {}
        if trip:
            parent['trip.groundTest'] = trip.get('groundTest', False)
            if trip.get('mlabUsage'): parent.update(flatten(trip['mlabUsage'], 'trip.mlabUsage.'))
        parent.update(packet_fields(measurement.get('packet'), 'measurement.'))
        route = measurement.get('route') or {}
        parent.update(flatten({k: v for k, v in route.items() if k != 'samples'}, 'measurement.route.'))
        provenance = measurement.get('raw') or {}
        parent.update({'measurement.library': provenance.get('library'), 'measurement.libraryVersion': provenance.get('version'), 'measurement.rawSource': provenance.get('source')})
        details = measurement.get('details') or {}
        parent.update(flatten({k: v for k, v in details.items() if k not in ('samples', 'baselineSamples', 'load')}, 'measurement.details.'))
        if isinstance(details.get('load'), dict):
            parent.update(flatten({k: v for k, v in details['load'].items() if k not in ('raw', 'packet', 'details', 'route', 'networkSnapshot')}, 'measurement.load.'))
        observations = list(samples(measurement))
        for ordinal, (phase, sample) in enumerate(observations):
            yield {**parent, 'session.id': data['session']['id'], 'row.kind': 'sample',
                   'sample.phase': phase, 'sample.ordinal': ordinal,
                   **flatten({k: v for k, v in sample.items() if k not in ('raw', 'rawResult', 'packet')}, 'sample.'),
                   **packet_fields(sample.get('packet'), 'sample.')}
        if not observations:
            yield {**parent, 'session.id': data['session']['id'], 'row.kind': 'measurement'}


def csv_text(rows):
    rows = list(rows)
    columns = list(dict.fromkeys(key for row in rows for key in row)) or ['session.id']
    output = io.StringIO(newline='')
    writer = csv.DictWriter(output, fieldnames=columns)
    writer.writeheader()
    for row in rows:
        writer.writerow({k: "'" + v if isinstance(v, str) and v.startswith(('=', '+', '-', '@', '\t', '\r', '\n')) else v for k, v in row.items()})
    return output.getvalue()


def schedule_window_rows(events):
    from datetime import datetime, timezone
    def iso(value):
        return datetime.fromtimestamp(value / 1000, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z') if isinstance(value,(int,float)) else None
    result = {}
    stages=['round_plan','round_window_admission','round_window_started','round_window_released']
    for event in sorted(events,key=lambda e:stages.index(e.get('kind')) if e.get('kind') in stages else -1):
        kind = event.get('kind','')
        if kind not in ('round_plan','round_window_admission','round_window_started','round_window_released'): continue
        d = event.get('details') or {}
        w = d.get('window') or (d if kind.startswith('round_window_') else {})
        if not w.get('id'): continue
        row = result.setdefault(w['id'], {'windowId':w['id'],'roundId':d.get('roundId'),'profile':d.get('profile')})
        row.update(plannedStartAt=iso(w.get('startAt')),plannedEndAt=iso(w.get('endAt')),actualStartAt=iso(w.get('startedAt')),
            actualReleaseAt=iso(w.get('releasedAt')),mlabFinishedAt=iso(w.get('mlabFinishedAt')),admitted=w.get('admitted'),
            status=('interrupted' if w.get('interrupted') else 'released') if w.get('finished') else 'started' if w.get('startedAt') is not None else 'admitted' if w.get('admitted') is True else 'not_admitted' if w.get('admitted') is False else 'planned',
            reason=w.get('reason',row.get('reason')),countsScope='planned_opportunities_not_packets')
        for column,key in [('excludedIcmpBursts','icmp_burst'),('excludedUdpBursts','udp_echo'),('excludedTcpAttempts','tcp_connect')]:
            row[column]=None if w.get('admitted') is None else (w.get('excluded') or {}).get(key) if w.get('admitted') else 0
        if d.get('profile'): row['profile']=d['profile']
    return list(result.values())
