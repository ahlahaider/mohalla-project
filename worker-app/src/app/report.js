// Standalone "Report someone" screen (/report): report a customer (from recent
// jobs or by mobile number) using POST /api/reports.
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  Screen, TopBar, Say, L, P, Btn, Card, Chip, Input, PhoneInput, Toggle, Avatar, ErrorBox, row,
} from '../ui/kit';
import { Ico, Tap } from '../ui/motion';
import { Warning, ShieldWarning, PaperPlaneTilt, CheckCircle, UserCircle } from '../ui/icons';
import { api } from '../lib/api';
import { useLang } from '../lib/i18n';
import { C, R } from '../ui/theme';

const REASONS = ['rCash', 'rFake', 'rRude', 'rOther'];

export default function ReportUser() {
  const params = useLocalSearchParams();
  const { t, u } = useLang();

  const [target, setTarget] = useState(
    params.userId ? { id: String(params.userId), name: String(params.name || '') } : null,
  );
  const [recentPeople, setRecentPeople] = useState([]);
  const [phone, setPhone] = useState('');
  const [pickedReason, setPickedReason] = useState(null);
  const [details, setDetails] = useState('');
  const [safety, setSafety] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [doneName, setDoneName] = useState(null);

  useFocusEffect(useCallback(() => {
    if (params.userId) return;
    api('/jobs/mine').then((d) => {
      const seen = new Map();
      for (const j of d.jobs || []) {
        if (j.otherId && j.customer && !seen.has(j.otherId)) {
          seen.set(j.otherId, { id: j.otherId, name: j.customer, photoUrl: j.otherPhotoUrl });
        }
      }
      setRecentPeople([...seen.values()].slice(0, 8)); // the 8 most recent is plenty to pick from
    }).catch(() => {});
  }, [params.userId]));

  const chooseReason = (key) => {
    setPickedReason(key);
    if (key === 'rRude') setSafety(true);
  };

  const fullReason = useMemo(() => {
    const head = pickedReason && pickedReason !== 'rOther' ? t(pickedReason) : '';
    return [head, details.trim()].filter(Boolean).join('. ');
  }, [pickedReason, details, t]);

  const hasWho = Boolean(target?.id) || phone.replace(/\D/g, '').length >= 10;
  const hasWhy = Boolean(fullReason) && (pickedReason !== 'rOther' || details.trim().length > 0);
  const ready = hasWho && hasWhy && !busy;

  const send = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const body = target?.id
        ? { againstId: target.id, reason: fullReason, safety }
        : { phone, reason: fullReason, safety };
      const res = await api('/reports', { method: 'POST', body });
      setDoneName(res.report?.against?.name || target?.name || phone);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (doneName) {
    return (
      <Screen
        top={<TopBar title={t('reportUserTitle')} ur={u('reportUserTitle')} onBack={() => router.replace('/home')} />}
        bottom={<Btn kind="henna" k="backToJobs" onPress={() => router.replace('/home')} />}
      >
        <View style={{ alignItems: 'center', gap: 14, paddingTop: 40 }}>
          <Ico icon={CheckCircle} tone="leaf" size={56} box={110} motion="pop" play round />
          <L k="reportDoneTitle" size={24} weight="heavy" align="center" />
          <P align="center">{t('reportDoneNote', { name: doneName })}</P>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      top={<TopBar title={t('reportUserTitle')} ur={u('reportUserTitle')} sub={t('reportUserSub')} />}
      bottom={<Btn kind="henna" k="sendReport" icon={PaperPlaneTilt} motion="drive" disabled={!ready} busy={busy} onPress={send} />}
    >
      <Card>
        <View style={{ gap: 12 }}>
          <View style={row.center}>
            <Ico icon={UserCircle} tone="henna" size={24} box={40} />
            <Say main={t('reportWhoQ')} ur={u('reportWhoQ')} size={18} weight="heavy" />
          </View>

          {target?.id && params.userId ? (
            <View style={row.center}>
              <Avatar name={target.name || '?'} size={44} />
              <P size={18} weight="heavy" color={C.ink}>{target.name}</P>
            </View>
          ) : (
            <>
              {recentPeople.length > 0 && (
                <View style={{ gap: 8 }}>
                  <P size={14} weight="bold" color={C.ink3}>{t('reportRecent')}</P>
                  <View style={row.wrap}>
                    {recentPeople.map((p) => (
                      <Chip
                        key={p.id}
                        main={p.name}
                        selected={target?.id === p.id}
                        onPress={() => { setTarget(target?.id === p.id ? null : p); setPhone(''); }}
                      />
                    ))}
                  </View>
                </View>
              )}

              <P size={14} weight="bold" color={C.ink3}>{t('reportByPhone')}</P>
              <PhoneInput
                value={phone}
                onChange={(v) => { setPhone(v); if (target) setTarget(null); }}
              />
            </>
          )}
        </View>
      </Card>

      <Card>
        <View style={{ gap: 10 }}>
          <View style={row.center}>
            <Ico icon={Warning} tone="saffron" size={24} box={40} />
            <Say main={t('reportWhyQ')} ur={u('reportWhyQ')} size={18} weight="heavy" />
          </View>
          {REASONS.map((k) => {
            const on = pickedReason === k;
            return (
              <Tap
                key={k}
                onPress={() => chooseReason(k)}
                selected={on}
                face={on ? C.hennaTint : C.card}
                edge={on ? C.henna : C.line}
                border={on ? C.henna : C.line}
                radius={R.md}
              >
                <View style={{ padding: 12 }}>
                  <Say main={t(k)} ur={u(k)} size={16} weight="heavy" />
                </View>
              </Tap>
            );
          })}
          <P size={15} weight="bold" style={{ marginTop: 4 }}>{t('reportDetails')}</P>
          <Input value={details} onChangeText={setDetails} multiline maxLength={1000} />
        </View>
      </Card>

      <Tap
        onPress={() => setSafety((s) => !s)}
        selected={safety}
        face={safety ? C.chilliTint : C.card}
        edge={safety ? C.chilli : C.line}
        border={safety ? C.chilli : C.line}
        radius={R.lg}
      >
        <View style={[row.between, { padding: 14, gap: 12 }]}>
          <Ico icon={ShieldWarning} tone="chilli" size={26} box={44} />
          <View style={{ flex: 1 }}>
            <Say main={t('reportSafetyLabel')} ur={u('reportSafetyLabel')} size={16} weight="heavy" color={C.chilliDeep} />
            <P size={13} color={C.ink2}>{t('reportSafetyHint')}</P>
          </View>
          <Toggle on={safety} />
        </View>
      </Tap>

      <ErrorBox error={error} />
    </Screen>
  );
}
