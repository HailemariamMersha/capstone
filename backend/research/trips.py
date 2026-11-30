"""A trip is a collection envelope, not a claim that a phone is currently online."""
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from .database import ResearchTrip, TripSegment, ResearchSession, TripPayment, database, now
from .auth import account, researcher, administrator
from .read_cache import invalidate
from .history_reset import guard
from .policies import PILOT_POLICY, HISTORICAL_PILOT_POLICY, HOURLY_PILOT_POLICIES, PAPER_POLICY, PAPER_SUITE, PAPER_POLICIES, PAPER_SUITES, require_consent

router = APIRouter()

class Flight(BaseModel):
    model_config = ConfigDict(extra='forbid')
    flightNumber: str | None = Field(None, max_length=120)
    departure: str | None = Field(None, max_length=120)
    arrival: str | None = Field(None, max_length=120)
    expectedMinutes: float | None = Field(None, ge=1, le=1440)

class Budget(BaseModel):
    model_config = ConfigDict(extra='forbid')
    transfers: int = Field(ge=0, le=260*1048576)
    diagnostics: int = Field(ge=0, le=20*1048576)
    uploads: int = Field(ge=0, le=20*1048576)

class MlabUsage(BaseModel):
    model_config = ConfigDict(extra='forbid')
    downloadClientBytes: int | None = Field(None, ge=0, le=9007199254740991)
    uploadClientBytes: int | None = Field(None, ge=0, le=9007199254740991)

class TripUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    revision: int = Field(ge=1)
    state: Literal['active', 'completed', 'interrupted']
    phase: Literal['watching', 'collecting', 'paused', 'finished']
    startedAt: int = Field(ge=0)
    endedAt: int | None = None
    firstQualifiedAt: int | None = None
    segmentCount: int = Field(ge=0, le=10000)
    flight: Flight
    used: Budget
    confidence: Literal['unconfirmed', 'asn_matched', 'network_only', 'gps_supported']
    provider: str | None = Field(None, max_length=100)
    reason: str | None = Field(None, max_length=300)
    policyVersion: str = Field(max_length=100)
    shadow: bool = False
    detectorPolicyVersion: str | None = Field(None, max_length=80)
    groundTest: bool | None = None
    mlabUsage: MlabUsage | None = None
    transferSchedule: Literal['hourly-v1'] | None = None
    measurementSuiteVersion: Literal['paper-core-v1', 'paper-core-v2'] | None = None
    suiteConfig: dict | None = None
    configVersion: int | None = Field(None, ge=1)
    configHash: str | None = Field(None, pattern=r'^[a-f0-9]{64}$')

@router.put('/trips/{trip_id}')
def update_trip(trip_id: str, body: TripUpdate, a=Depends(account), db: Session=Depends(database), view: str=Query('full', pattern='^(full|receipt)$')):
    guard(db, 'trip', trip_id, a.user_id, body.startedAt)
    require_consent(a, body.policyVersion)
    if body.policyVersion in HOURLY_PILOT_POLICIES | {HISTORICAL_PILOT_POLICY} | PAPER_POLICIES:
        if any(not getattr(body.flight, k) or not getattr(body.flight, k).strip() for k in ('flightNumber', 'departure', 'arrival')):
            raise HTTPException(422, 'Flight number, departure and arrival are required')
        if body.groundTest is None:
            raise HTTPException(422, 'Pilot requires explicit test provenance')
    if body.policyVersion in HOURLY_PILOT_POLICIES and (body.transferSchedule != 'hourly-v1' or body.flight.expectedMinutes is not None):
        raise HTTPException(422, 'New pilot trips require hourly scheduling without expected duration')
    if body.policyVersion in PAPER_POLICIES and (body.measurementSuiteVersion != PAPER_SUITES[body.policyVersion] or body.transferSchedule is not None or body.flight.expectedMinutes is not None):
        raise HTTPException(422, 'Paper trips require their recorded suite without controlled transfers or expected duration')
    if body.policyVersion not in PAPER_POLICIES and body.measurementSuiteVersion is not None:
        raise HTTPException(422, 'Measurement suite does not match the trip policy')
    if len(trip_id) != 32 or any(c not in '0123456789abcdef' for c in trip_id):
        raise HTTPException(422, 'Invalid trip identifier')
    if body.shadow and a.role not in ('researcher', 'administrator'):
        raise HTTPException(403, 'Researcher access required for shadow mode')
    if (body.state == 'active') != (body.phase != 'finished') or (body.state == 'active') != (body.endedAt is None):
        raise HTTPException(422, 'Inconsistent trip lifecycle')
    if body.endedAt is not None and body.endedAt < body.startedAt:
        raise HTTPException(422, 'Invalid trip interval')
    transfer_cap = (260 if body.policyVersion == 'flight-mlab-2026-11-02' else 60) * 1048576
    if body.used.transfers > transfer_cap:
        raise HTTPException(422, 'Transfer reservation exceeds versioned policy')
    if body.policyVersion == PAPER_POLICY:
        import hashlib, json
        if not body.suiteConfig or body.configVersion != body.suiteConfig.get('configVersion'):
            raise HTTPException(422, 'Versioned suite snapshot required')
        if body.suiteConfig.get('policyVersion') != body.policyVersion or body.suiteConfig.get('suiteVersion') != body.measurementSuiteVersion:
            raise HTTPException(422, 'Suite and policy provenance disagree')
        canonical = json.dumps(body.suiteConfig, sort_keys=True, separators=(',', ':'), ensure_ascii=False)
        try: digest=hashlib.sha256(canonical.encode()).hexdigest()
        except UnicodeError: raise HTTPException(422, 'Invalid suite text encoding')
        if digest != body.configHash:
            raise HTTPException(422, 'Suite configuration hash mismatch')
    raw = body.model_dump()
    # Preserve the exact legacy manifest shape for unchanged revision retries.
    for field in ('detectorPolicyVersion', 'groundTest', 'mlabUsage', 'transferSchedule', 'measurementSuiteVersion', 'suiteConfig', 'configVersion', 'configHash'):
        if getattr(body, field) is None:
            raw.pop(field, None)
    if body.policyVersion in HOURLY_PILOT_POLICIES | PAPER_POLICIES:
        raw['flight'].pop('expectedMinutes', None)
    t = db.scalar(select(ResearchTrip).where(ResearchTrip.id == trip_id).with_for_update())
    changed = t is None or t.raw != raw
    if t:
        if t.owner_id != a.user_id: raise HTTPException(404, 'Trip not found')
        if body.revision < t.revision or (body.revision == t.revision and raw != t.raw):
            raise HTTPException(409, 'Trip revision conflict')
        if body.mlabUsage is not None:
            previous = t.raw.get('mlabUsage') or {}
            for k, value in body.mlabUsage.model_dump().items():
                if previous.get(k) is not None and (value is None or value < previous[k]):
                    raise HTTPException(409, 'M-Lab usage cannot move backwards')
        if t.raw.get('configHash') and t.raw['configHash'] != body.configHash:
            raise HTTPException(409, 'Trip configuration is immutable')
        if t.raw.get('groundTest') and not body.groundTest:
            raise HTTPException(409, 'Ground-test provenance cannot be cleared')
        if body.policyVersion != t.raw['policyVersion']:
            raise HTTPException(409, 'Trip policy cannot change')
        if body.transferSchedule != t.raw.get('transferSchedule'):
            raise HTTPException(409, 'Trip transfer schedule cannot change')
        if body.detectorPolicyVersion != t.raw.get('detectorPolicyVersion'):
            raise HTTPException(409, 'Trip detector policy cannot change')
        if body.measurementSuiteVersion != t.raw.get('measurementSuiteVersion'):
            raise HTTPException(409, 'Trip measurement suite cannot change')
        if body.startedAt != t.raw['startedAt'] or body.segmentCount < t.raw['segmentCount']:
            raise HTTPException(409, 'Trip history cannot move backwards')
        if any(raw['used'][k] < t.raw['used'][k] for k in raw['used']):
            raise HTTPException(409, 'Budget counters cannot move backwards')
        if t.raw['state'] != 'active' and raw != t.raw:
            # Retried uploads can advance counters/revision, but never reopen or append segments.
            for key in ('state', 'phase', 'endedAt', 'segmentCount', 'flight'):
                if raw[key] != t.raw[key]: raise HTTPException(409, 'Closed trip cannot be changed')
        t.raw, t.revision, t.received_at = raw, body.revision, now()
    else:
        t = ResearchTrip(id=trip_id, owner_id=a.user_id, participant_id=a.participant_id, revision=body.revision, raw=raw)
        db.add(t)
    if changed: invalidate(db, trip_id)
    db.commit()
    return receipt(db, t) if view == 'receipt' else describe(db, t)


def receipt(db, trip):
    complete = db.scalar(select(func.count()).select_from(TripSegment)
        .join(ResearchSession, ResearchSession.id == TripSegment.session_id)
        .where(TripSegment.trip_id == trip.id, ResearchSession.completed_at.is_not(None)))
    received = db.scalar(select(func.count()).select_from(TripSegment).where(TripSegment.trip_id == trip.id))
    return {'id': trip.id, 'acceptedRevision': trip.revision, 'expectedSegments': trip.raw['segmentCount'],
            'receivedSegments': received, 'completeSegments': complete,
            'uploadComplete': trip.raw['state'] != 'active' and complete == received == trip.raw['segmentCount']}


@router.get('/trips/{trip_id}/receipt')
def trip_receipt(trip_id: str, a=Depends(account), db: Session=Depends(database)):
    guard(db, 'trip', trip_id, a.user_id)
    trip = db.get(ResearchTrip, trip_id)
    if not trip or trip.owner_id != a.user_id:
        raise HTTPException(404, 'Trip not found')
    return receipt(db, trip)

def describe(db, t, segments=None):
    if segments is None:
        segments = list(db.execute(select(TripSegment.ordinal, ResearchSession.id, ResearchSession.completed_at).join(ResearchSession, ResearchSession.id == TripSegment.session_id).where(TripSegment.trip_id == t.id).order_by(TripSegment.ordinal)))
    complete = {r.ordinal for r in segments if r.completed_at}
    missing = [i for i in range(t.raw['segmentCount']) if i not in complete]
    return {'id': t.id, 'participantId': t.participant_id, **t.raw, 'receivedAt': t.received_at,
            'uploadComplete': t.raw['state'] != 'active' and not missing,
            'missingSegments': missing,
            'segments': [{'index': r.ordinal, 'sessionId': r.id, 'uploaded': bool(r.completed_at)} for r in segments]}

def listing(db, owner, offset, limit, confidence=None, provider=None, include_summary=False, include_ground=True):
    query = select(ResearchTrip)
    if not include_ground: query = query.where(ResearchTrip.raw['groundTest'].as_boolean().is_not(True))
    if owner: query = query.where(ResearchTrip.owner_id == owner)
    if confidence: query = query.where(ResearchTrip.raw['confidence'].as_string() == confidence)
    if provider: query = query.where(ResearchTrip.raw['provider'].as_string() == provider)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    trips = list(db.scalars(query.order_by(ResearchTrip.received_at.desc()).offset(offset).limit(limit)))
    # Fetch links for the page together, rather than one database round trip per card.
    segments = {t.id: [] for t in trips}
    if trips:
        for row in db.execute(select(TripSegment.trip_id, TripSegment.ordinal, ResearchSession.id, ResearchSession.completed_at)
            .join(ResearchSession, ResearchSession.id == TripSegment.session_id)
            .where(TripSegment.trip_id.in_(segments)).order_by(TripSegment.ordinal)):
            segments[row.trip_id].append(row)
    items = [describe(db, t, segments[t.id]) for t in trips]
    if include_summary:
        from .trip_summary import summaries
        values = summaries(db, [t.id for t in trips])
        for item in items:
            item['summary'] = values[item['id']]
    return {'total': total, 'items': items}

@router.get('/trips')
def own_trips(a=Depends(account), db: Session=Depends(database), offset: int=Query(0, ge=0), limit: int=Query(50, ge=1, le=100)):
    return listing(db, a.user_id, offset, limit)

@router.get('/research/trips')
def research_trips(a=Depends(researcher), db: Session=Depends(database), offset: int=Query(0, ge=0), limit: int=Query(50, ge=1, le=100), confidence: str | None=None, provider: str | None=None, includeGroundTests: bool=False, view: str=Query('full', pattern='^(full|compact)$'), q: str='', kind: str=Query('all', pattern='^(all|study|ground)$'), since: str | None=None, until: str | None=None):
    if view == 'compact':
        from .trip_views import compact_listing
        return compact_listing(db, offset, limit, q, provider or '', kind, since, until)
    return listing(db, None, offset, limit, confidence, provider, include_summary=True, include_ground=includeGroundTests)


class PaymentDetails(BaseModel):
    model_config = ConfigDict(extra='forbid')
    netId: str = Field(min_length=2, max_length=32)

@router.put('/trips/{trip_id}/payment')
def save_payment(trip_id: str, body: PaymentDetails, a=Depends(account), db: Session=Depends(database)):
    import re
    require_consent(a, PILOT_POLICY)
    trip = db.scalar(select(ResearchTrip).where(ResearchTrip.id == trip_id).with_for_update())
    if not trip or trip.owner_id != a.user_id:
        raise HTTPException(404, 'Trip not found')
    netid = body.netId.strip().lower()
    if not re.fullmatch(r'[a-z][a-z0-9]{1,31}', netid):
        raise HTTPException(422, 'Enter a NetID without an email domain')
    previous = db.get(TripPayment, trip_id)
    if previous and previous.netid != netid:
        raise HTTPException(409, 'Started-trip payment details cannot change')
    if not previous:
        db.add(TripPayment(trip_id=trip_id, owner_id=a.user_id, netid=netid))
    db.commit()
    return {'saved': True}

@router.get('/admin/payments')
def payments(response: Response, offset: int = Query(0, ge=0), limit: int = Query(25, ge=1, le=100),
             a=Depends(administrator), db: Session=Depends(database)):
    response.headers['Cache-Control'] = 'no-store'
    query = select(TripPayment, ResearchTrip).join(ResearchTrip, ResearchTrip.id == TripPayment.trip_id)
    rows = db.execute(query.order_by(TripPayment.received_at.desc(), TripPayment.trip_id).offset(offset).limit(limit))
    return {'total': db.scalar(select(func.count()).select_from(TripPayment)), 'items': [
        {'tripId': trip.id, 'participantId': trip.participant_id, 'netId': payment.netid,
         'flight': trip.raw['flight'], 'startedAt': trip.raw['startedAt'],
         'receivedAt': payment.received_at, 'selfReported': True}
        for payment, trip in rows]}
