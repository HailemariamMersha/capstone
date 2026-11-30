import React, { useState } from 'react';
import { Button, List, Text } from 'react-native-paper';
import { View, StyleSheet } from 'react-native';
import { frequencyLedger, type FrequencyLedger } from '../reference/ledger';
const bytes = (value: number | null | undefined) =>
  value == null ? 'unknown' : `${(value / 1e6).toFixed(2)} MB`;
export default function MlabDiagnostics() {
  const [open, setOpen] = useState(false),
    [ledger, setLedger] = useState<FrequencyLedger | null>(null),
    [error, setError] = useState('');
  async function refresh() {
    try {
      setError('');
      setLedger(await frequencyLedger());
    } catch {
      setError('Frequency history is unavailable; no records were reset.');
    }
  }
  return (
    <List.Accordion
      title="M-Lab diagnostics"
      expanded={open}
      onPress={() => {
        setOpen(!open);
        if (!open) refresh();
      }}
    >
      <View style={styles.panel}>
        <Text>
          Two first-hour opportunities, then hourly, share one installation-wide
          history. The second-pair 30-minute exception requires the same trip’s
          recorded first pair. Bytes are reported without a data cap.
        </Text>
        <Button onPress={refresh}>Refresh frequency history</Button>
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
        {ledger ? (
          <>
            <Text>
              {ledger.usedPairs}/{ledger.maxPairs} pair slots in the rolling day
              · {ledger.reason}
            </Text>
            <Text>
              Minimum spacing: {Math.round(ledger.minSpacingMs / 60000)} min.
              Next locally eligible:{' '}
              {ledger.nextEligibleAt == null
                ? 'unavailable'
                : new Date(ledger.nextEligibleAt).toLocaleString()}
            </Text>
            {ledger.entries.map(e => (
              <View key={e.id} style={styles.entry}>
                <Text selectable>{e.id}</Text>
                <Text>
                  {e.status}
                  {e.groundTest === true
                    ? ' · ground test'
                    : e.groundTest === false
                    ? ' · study'
                    : ''}{' '}
                  · {Math.floor(e.ageMs / 60000)} min old
                  {e.migrated ? ' · migrated' : ''}
                  {e.pending ? ' · pending' : ''}
                </Text>
                <Text>
                  Observed download {bytes(e.observedDownloadBytes)} · upload{' '}
                  {bytes(e.observedUploadBytes)}
                </Text>
                {e.legacyChargedBytes != null ? (
                  <Text>
                    Historical allowance charge: {bytes(e.legacyChargedBytes)}.
                    This is not measured traffic and no longer blocks tests.
                  </Text>
                ) : null}
              </View>
            ))}
            <Text>
              Payload counters exclude transport overhead. Unknown usage remains
              unknown. Ground and participant tests share count/spacing limits.
            </Text>
          </>
        ) : !error ? (
          <Text>Frequency diagnostics unavailable on this build.</Text>
        ) : null}
      </View>
    </List.Accordion>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 16, gap: 10 },
  entry: { paddingVertical: 8 },
});
