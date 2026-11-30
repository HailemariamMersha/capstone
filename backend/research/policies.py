"""Versioned consent; historical evidence stays uploadable without rewriting manifests."""
from fastapi import HTTPException
from pathlib import Path
import json
_SUITE = json.loads((Path(__file__).resolve().parents[2] / "src/config/suite.json").read_text())
LEGACY_CONSENT = 'skymeasure-flight-mlab-2026-11-02'
HISTORICAL_PILOT_CONSENT = 'skymeasure-flight-pilot-2026-11-14'
PREVIOUS_CONSENT_VERSION = 'skymeasure-flight-payment-2026-11-20'
PREVIOUS_PAPER_CONSENT = 'skymeasure-paper-core-2026-11-25'
CONSENT_VERSION = _SUITE['consentVersion']
PREVIOUS_PAPER_POLICY = 'flight-paper-core-2026-11-25'
PAPER_POLICY = _SUITE['policyVersion']
PREVIOUS_V2_POLICY = 'flight-paper-core-2026-11-29'
PREVIOUS_V2_CONSENT = 'skymeasure-paper-core-2026-11-29'
PREVIOUS_HOURLY_POLICY = 'flight-paper-core-2026-11-30-hourly'
PREVIOUS_HOURLY_CONSENT = 'skymeasure-paper-core-2026-11-30-hourly'
PAPER_POLICIES = {PREVIOUS_PAPER_POLICY, PREVIOUS_V2_POLICY, PREVIOUS_HOURLY_POLICY, PAPER_POLICY}
PAPER_SUITE = _SUITE['suiteVersion']
PAPER_SUITES = {PREVIOUS_PAPER_POLICY: 'paper-core-v1', PREVIOUS_V2_POLICY:'paper-core-v2', PREVIOUS_HOURLY_POLICY:'paper-core-v2', PAPER_POLICY:PAPER_SUITE}
HISTORICAL_PILOT_POLICY = 'flight-pilot-uncapped-2026-11-14'
PREVIOUS_PILOT_POLICY = 'flight-pilot-hourly-2026-11-20'
PILOT_POLICY = 'flight-pilot-delivery-2026-11-23'
HOURLY_PILOT_POLICIES = {PREVIOUS_PILOT_POLICY, PILOT_POLICY}
ACCEPTED_CONSENTS = {LEGACY_CONSENT, HISTORICAL_PILOT_CONSENT, PREVIOUS_CONSENT_VERSION, PREVIOUS_PAPER_CONSENT, PREVIOUS_V2_CONSENT, PREVIOUS_HOURLY_CONSENT, CONSENT_VERSION}

def require_consent(account, policy=None):
    accepted = ({CONSENT_VERSION} if policy == PAPER_POLICY else
                {PREVIOUS_HOURLY_CONSENT,CONSENT_VERSION} if policy==PREVIOUS_HOURLY_POLICY else
                {PREVIOUS_V2_CONSENT,PREVIOUS_HOURLY_CONSENT,CONSENT_VERSION} if policy==PREVIOUS_V2_POLICY else
                {PREVIOUS_PAPER_CONSENT, PREVIOUS_V2_CONSENT, PREVIOUS_HOURLY_CONSENT, CONSENT_VERSION} if policy == PREVIOUS_PAPER_POLICY else
                {PREVIOUS_CONSENT_VERSION, PREVIOUS_PAPER_CONSENT, PREVIOUS_V2_CONSENT, PREVIOUS_HOURLY_CONSENT, CONSENT_VERSION} if policy in HOURLY_PILOT_POLICIES else ACCEPTED_CONSENTS)
    if account.consent_version not in accepted:
        raise HTTPException(403, 'Review the required research information before uploading')
