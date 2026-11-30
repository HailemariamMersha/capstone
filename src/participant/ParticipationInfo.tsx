import { SUITE } from '../config/suiteConfig';
import React, { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { MaterialDesignIcons } from '@react-native-vector-icons/material-design-icons';
import { theme } from './theme';

const fullDetails =
  'SkyMeasure studies network connectivity using active ICMP, TCP, UDP, traceroutes, DNS resolver discovery and small CDN object fetches. Start once per trip and stop whenever you wish. Tests use battery and data: M-Lab has a rolling 2.5 GB application-payload allowance across trips. The default profile schedules a first window near minute 13 and then every six hours, subject to four pair attempts per rolling day. A separately approved hourly profile requires disclosure and may allow up to sixteen pairs. Budgets can stop a test early; partial results remain marked partial. Other application-accounted allocations remain 60 MiB CDN content, 20 MiB diagnostics/context and 20 MiB live uploads. Network overhead and post-trip uploads are additional. Records save locally, with closed chunks uploaded in brief idle opportunities over Wi-Fi by default. We store timing, failures, IP addresses, available Wi-Fi identifiers, battery, ASN-based detection decisions and required participant-reported flight details. Your required NYU NetID is stored separately for payment reconciliation and is accessible only to study administrators, not ordinary researchers or measurement exports. It is participant-reported and does not verify eligibility. Automatic trips do not collect GPS observations. We never save GPS coordinates or monitor other apps or browsing. Participation is pseudonymous, not unidentifiable: flight details, times and public IPs can identify a journey or person when combined with other information. Approved researchers can access these records. Starting a trip authorizes the M-Lab NDT7 download/upload windows stated by this build after suitable connectivity is detected. The default allows four attempts per rolling 24 hours across trips. The rolling 2.5 GB allowance can stop an active pair, and fast connections can consume substantial data. Upload counters can include conservatively charged queued data; interrupted runs with uncertain accounting retain their reservation. Stop and watchdog time limits remain. Recorded client payload counters exclude transport overhead and are not exact carrier-billed traffic. M-Lab collects and publicly publishes your public IP address, test time and network performance data under its platform privacy policy (https://www.measurementlab.net/privacy/). This publication is separate from our private research database; deleting SkyMeasure data does not remove M-Lab publications. We do not send M-Lab your flight form or GPS observations. DNS discovery sends a fresh random hostname to NextDNS; it contains no participant identifier. CDN fetches contact Google, Cloudflare, Microsoft, jsDelivr and jQuery to fetch the same public JavaScript object. These services see your public IP and request time. We retain timing, a body hash and selected response headers, not downloaded content, cookies or credentials. Stop trip ends testing. Saved results continue uploading with a visible notification, respecting your Wi-Fi/mobile-data preference. Uploading pauses after ten minutes without progress and retries automatically later; it cannot retract data already sent. You can request deletion; reinstalling or resetting the app may lose access to your anonymous identity. This is staging research information requiring study-team approval before recruitment.';
function Note({
  title,
  children,
  icon,
}: {
  title: string;
  children: React.ReactNode;
  icon: React.ComponentProps<typeof MaterialDesignIcons>['name'];
}) {
  return (
    <View style={styles.note}>
      <View style={styles.icon} accessible={false}>
        <MaterialDesignIcons
          name={icon}
          size={22}
          color={theme.colors.primary}
        />
      </View>
      <View style={styles.copy}>
        <Text variant="titleMedium" style={styles.title}>
          {title}
        </Text>
        <Text style={styles.description}>{children}</Text>
      </View>
    </View>
  );
}
export default function ParticipationInfo() {
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.content}>
      <Note title="Connection tests" icon="wifi">
        SkyMeasure runs connection and speed tests to help researchers
        understand in-flight Wi-Fi. Tests use data and battery; speed tests can
        use substantial data. M-Lab has a shared rolling allowance and can use
        gigabytes. You can stop at any time.
      </Note>
      <Note title="Your privacy matters" icon="shield-check-outline">
        Researchers receive connection results, available Wi-Fi identifiers and
        flight details you add. These may identify a journey. Automatic trips do
        not collect GPS.
      </Note>
      <Note title="Payment information" icon="account-outline">
        Your NYU NetID is required for payment reconciliation. Only study
        administrators can access it. It is stored separately from measurement
        exports.
      </Note>
      <View style={styles.publication}>
        <Text variant="titleMedium" style={styles.title}>
          About the M-Lab speed test
        </Text>
        <Text style={styles.description}>
          This build uses{' '}
          {SUITE.mlab.profile === 'hourly'
            ? 'hourly windows, up to sixteen pairs'
            : 'six-hour windows, up to four pairs'}{' '}
          per rolling day, within the shared allowance. M-Lab collects and
          publicly publishes your public IP address and test results. Deleting
          your SkyMeasure data does not remove M-Lab publications.
        </Text>
        <Button
          accessibilityLabel="Read M-Lab public data policy"
          onPress={() =>
            Linking.openURL('https://www.measurementlab.net/privacy/').catch(
              () => {},
            )
          }
          style={styles.policy}
        >
          M-Lab public data policy
        </Button>
      </View>
      <Button
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)}
      >
        {expanded ? 'Hide study details' : 'Read full study details'}
      </Button>
      {expanded && <Text style={styles.description}>{fullDetails}</Text>}
    </View>
  );
}
const styles = StyleSheet.create({
  content: { gap: 20 },
  note: { flexDirection: 'row', gap: 14 },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#E8F5F1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, gap: 6 },
  title: { fontWeight: '600' },
  description: { color: theme.colors.onSurfaceVariant, lineHeight: 23 },
  publication: {
    padding: 20,
    borderRadius: 22,
    backgroundColor: '#E8F5F1',
    gap: 10,
  },
  policy: { alignSelf: 'flex-start', marginLeft: -12 },
});
