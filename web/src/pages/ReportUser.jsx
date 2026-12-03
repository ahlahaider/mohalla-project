// Standalone "Report a user" screen (/report and /report/:id).
// Uses POST /api/reports to report a worker (from their profile, a past job,
// or by entering their mobile number). Safety reports pause the account
// immediately while Mohalla checks.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ShieldWarning, Warning, PaperPlaneTilt, CheckCircle, HouseLine, Phone, UserCircle,
} from '@phosphor-icons/react';
import { api, errorText } from '../api.js';
import { useLang } from '../i18n.jsx';
import { TopBar, Ico, Say, Avatar, Loading, ErrorBox } from '../ui/kit.jsx';

const REASONS = ['rCash', 'rFake', 'rRude', 'rOther'];

export default function ReportUser() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const L = useLang();
  const { t } = L;

  const [target, setTarget] = useState(
    id ? { id, name: params.get('name') || '', photoUrl: null } : null,
  );
  const [recentPeople, setRecentPeople] = useState([]);
  const [loading, setLoading] = useState(Boolean(id));
  const [phone, setPhone] = useState('');
  const [pickedReason, setPickedReason] = useState(null);
  const [details, setDetails] = useState('');
  const [safety, setSafety] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [doneName, setDoneName] = useState(null);

  useEffect(() => {
    let alive = true;
    if (id) {
      setLoading(true);
      api(`/workers/${id}`)
        .then((d) => alive && setTarget({ id: d.worker.id, name: d.worker.name, photoUrl: d.worker.photoUrl }))
        .catch(() => {})
        .finally(() => alive && setLoading(false));
    } else {
      api('/jobs/mine')
        .then((d) => {
          if (!alive) return;
          const seen = new Map();
          for (const j of d.jobs || []) {
            if (j.otherId && j.worker && !seen.has(j.otherId)) {
              seen.set(j.otherId, { id: j.otherId, name: j.worker, photoUrl: j.otherPhotoUrl });
            }
          }
          setRecentPeople([...seen.values()].slice(0, 8)); // the 8 most recent is plenty to pick from
        })
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [id]);

  // Pre-enable safety flag if user picks "Rude or unsafe behaviour".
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
  const ready = hasWho && hasWhy && !sending;

  async function submit() {
    if (!ready) return;
    setSending(true);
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
      setSending(false);
    }
  }

  if (loading) return <><TopBar title={t('reportUserTitle')} /><Loading /></>;

  if (doneName) {
    return (
      <main className="thanks">
        <Ico icon={CheckCircle} tone="leaf" size={64} box={110} className="pop-in" />
        <h1>{t('reportDoneTitle')}</h1>
        <p style={{ fontWeight: 600, fontSize: 18 }}>{t('reportDoneNote', { name: doneName })}</p>
        <Link to="/" className="btn btn--henna"><HouseLine size={26} weight="duotone" /><Say k="backHome" /></Link>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          onClick={() => {
            setDoneName(null);
            setPickedReason(null);
            setDetails('');
            setSafety(false);
            setPhone('');
            if (id) navigate('/report', { replace: true });
            else setTarget(null);
          }}
        >
          {t('reportAnother')}
        </button>
      </main>
    );
  }

  return (
    <>
      <TopBar title={t('reportUserTitle')} sub={t('reportUserSub')} />

      <main className="page">
        <section className="card qcard">
          <h2 className="q"><Ico icon={UserCircle} tone="henna" size={24} box={38} /><Say k="reportWhoQ" /></h2>

          {id && target ? (
            <div className="box row" style={{ gap: 12 }}>
              <Avatar name={target.name || '?'} photoUrl={target.photoUrl} size={48} />
              <b style={{ fontSize: 18 }}>{target.name || 'Worker'}</b>
            </div>
          ) : (
            <>
              {recentPeople.length > 0 && (
                <div className="stack" style={{ gap: 8 }}>
                  <div className="section-label">{t('reportRecent')}</div>
                  <div className="chips">
                    {recentPeople.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="chip no-icon"
                        aria-pressed={target?.id === p.id}
                        onClick={() => { setTarget(target?.id === p.id ? null : p); setPhone(''); }}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="field">
                <span className="field-label" style={{ justifyContent: 'flex-start', alignItems: 'center' }}>
                  <Ico icon={Phone} tone="ink" size={20} box={34} />
                  <Say k="reportByPhone" />
                </span>
                <input
                  className="input"
                  type="tel"
                  inputMode="tel"
                  placeholder="0300 1234567"
                  value={phone}
                  onChange={(e) => { setPhone(e.target.value); if (target) setTarget(null); }}
                />
              </label>
            </>
          )}
        </section>

        <section className="card qcard">
          <h2 className="q"><Ico icon={Warning} tone="saffron" size={24} box={38} /><Say k="reportWhyQ" /></h2>
          <div className="stack">
            {REASONS.map((k) => (
              <button
                key={k}
                type="button"
                className="area-option"
                style={{ minHeight: 60 }}
                aria-pressed={pickedReason === k}
                onClick={() => chooseReason(k)}
              >
                <Say k={k} />
              </button>
            ))}
          </div>

          <label className="field">
            <span className="field-label"><Say k="reportDetails" /></span>
            <textarea
              className="input"
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value.slice(0, 1000))}
            />
          </label>
        </section>

        <button
          type="button"
          className="area-option"
          aria-pressed={safety}
          style={{
            borderColor: safety ? 'var(--chilli)' : undefined,
            background: safety ? 'var(--chilli-tint)' : undefined,
          }}
          onClick={() => setSafety((s) => !s)}
        >
          <Ico icon={ShieldWarning} tone="chilli" size={24} box={42} />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 4, textAlign: 'left', flex: 1 }}>
            <Say k="reportSafetyLabel" />
            <span className="muted" style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>{t('reportSafetyHint')}</span>
          </span>
        </button>

        <ErrorBox>{error && errorText(error, L)}</ErrorBox>
      </main>

      <div className="sticky-bar">
        <button type="button" className="btn btn--henna" disabled={!ready} onClick={submit}>
          <PaperPlaneTilt size={26} weight="duotone" /><Say k="sendReport" />
        </button>
      </div>
    </>
  );
}
