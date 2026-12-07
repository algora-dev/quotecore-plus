import { intelligenceAccessEnabled } from '@/app/lib/intelligence/owner-pilot/access';
import type { Metadata } from 'next';
import { PushSessionBridge } from '@/app/components/pwa/PushSessionBridge';

export const metadata: Metadata = {
  icons: {
    icon: [
      { url: '/app-favicon.ico' },
      { url: '/app-icon.png', type: 'image/png' },
    ],
    apple: [{ url: '/app-apple-icon.png' }],
  },
};
import { ReactNode } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { LogoutButton } from '@/app/components/auth/LogoutButton';
import { QcAppShell } from '@/app/components/workspace/QcAppShell';
import { DemoShellToggle } from '@/app/components/workspace/DemoShellToggle';
import { AlertBell } from '@/app/components/alerts/AlertBell';
import { InboxLink } from '@/app/components/alerts/InboxLink';
import { HelpDrawerTrigger, HelpDrawerPanel } from '@/app/components/docs/HelpDrawer';
import { HelpDrawerProvider } from '@/app/components/docs/HelpDrawerContext';
import { HelpDrawerLayout } from '@/app/components/docs/HelpDrawerLayout';
import { AssistantWidget } from '@/app/components/assistant/AssistantWidget';
import { SmartAssistantLauncher } from '@/app/components/smart-assistant/SmartAssistantLauncher';
import { LEGACY_Q_ENABLED } from '@/app/lib/assistant/legacyQ';
import { smartAssistantFeatureAvailable } from '@/app/lib/smart-assistant/access.server';
import { loadCompanyContext } from '@/app/lib/data/company-context';
import { createSupabaseServerClient, getCurrentProfile } from '@/app/lib/supabase/server';
import { loadCompanyEntitlements } from '@/app/lib/billing/entitlements';
import { EntitlementBanner } from '@/app/components/billing/EntitlementBanner';
import { QuotaBanner } from '@/app/components/billing/QuotaBanner';
import { GlobalAnnouncementBanner } from '@/app/components/GlobalAnnouncementBanner';
import { ImpersonationBanner } from '@/app/components/ImpersonationBanner';
import { UserImpersonationBanner } from '@/app/components/UserImpersonationBanner';
import { getAnnouncement } from '@/app/admin/(dashboard)/settings/actions';
import { getActiveDemoContext } from '@/app/lib/demo/context';
import { DemoExperience } from '@/app/components/demo/DemoExperience';
import { OnboardingNudges } from './OnboardingNudges';
import { loadOnboardingNudgeState } from '@/app/lib/onboarding/nudge-state';
import { isFreeWorkspaceCompany } from '@/app/lib/billing/free-workspace';
import { readRealWorkspaceSlug } from '@/app/lib/demo/owner';
import { appUrl, demoUrl } from '@/lib/app-url';
import { createAdminClient } from '@/app/lib/supabase/admin';

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  const { company } = await loadCompanyContext();
  const slug = company.slug;

  if (slug !== workspaceSlug) {
    redirect(`/${slug}`);
  }

  // Single source of truth for feature gating in this workspace shell. The
  // entitlements snapshot is cached per request via React `cache()`, so
  // downstream callers can re-call loadCompanyEntitlements without a
  // second DB round-trip.
  const entitlements = await loadCompanyEntitlements(company.id);

  // ── PAID-UPFRONT GATE (2026-09-16) ────────────────────────────────
  // Companies whose effective plan is inactive (never paid, canceled,
  // no comp) never see the workspace - they're sent to the paywall
  // until they subscribe or are manually comped. Paid/comped users pass
  // through untouched. The paywall route lives OUTSIDE this layout so
  // there is no redirect loop. Admin routes are not affected.
  if (!entitlements.isActive) {
    redirect('/paywall');
  }
  // ── END PAID-UPFRONT GATE ────────────────────────────────────────

  const _workspaceLabel = company.name ? company.name.slice(0, 10) : 'Workspace';
  const profile = await getCurrentProfile();
  const demoContext = await getActiveDemoContext(company.id);

  // Demo toggle (2026-11-02): "Demo" from the real workspace, "My Workspace"
  // inside the sandbox. The demo identity lives in its own cookie namespace, so
  // both sessions coexist and switching is plain navigation - no re-login.
  // Production's demo host is entirely demo-namespace, so the back link must
  // be absolute (app host + real slug); single-host testing uses /<slug>.
  const shellHost = (await headers()).get('host') || '';
  const realSlug = demoContext ? await readRealWorkspaceSlug(shellHost) : null;
  const demoToggleHref = demoContext
    ? (realSlug ? `${appUrl(shellHost)}/${realSlug}` : (appUrl(shellHost) || '/'))
    : `${demoUrl(shellHost)}/demo`;
  const supabase = await createSupabaseServerClient();

  // Per-user demo-toggle visibility (owner 2026-11-03): checkbox lives at the
  // top of Settings. Read directly here (same pattern as the assistant pref).
  const { data: demoTogglePref } = await supabase
    .from('users')
    .select('hide_demo_toggle')
    .eq('id', profile.id)
    .maybeSingle();
  const hideDemoToggle = (demoTogglePref as unknown as { hide_demo_toggle?: boolean } | null)?.hide_demo_toggle ?? false;

  // Workspace activity metric (owner 2026-11-03): bump at most once an hour.
  // Service-role write; last_activity_at is not user-writable through RLS.
  try {
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    // Structural cast (no `any`): last_activity_at is newer than the
    // generated types, matching the rpc() pattern in entitlements.ts.
    await (createAdminClient() as unknown as {
      from(table: string): {
        update(row: Record<string, unknown>): {
          eq(col: string, val: string): { or(filter: string): Promise<{ error: unknown }> };
        };
      };
    })
      .from('companies')
      .update({ last_activity_at: new Date().toISOString() })
      .eq('id', company.id)
      .or(`last_activity_at.is.null,last_activity_at.lt.${hourAgo}`);
  } catch { /* metric only - never block the shell */ }
  const demoToggle = hideDemoToggle ? null : <DemoShellToggle active={demoContext ? 'demo' : 'workspace'} otherHref={demoToggleHref} />;

  // Load alerts for the bell. The bell is a PREVIEW surface only: it shows
  // alerts that haven't been "Cleared" from the bell (bell_cleared_at IS NULL),
  // completely independent of Message Center read/archive state. Clearing the
  // bell never touches is_read/status, so MC keeps its own unread/orange state.
  const { data: alerts } = await supabase
    .from('alerts')
    .select('id, alert_type, title, message, is_read, created_at, quote_id, order_id, invoice_id')
    .eq('company_id', company.id)
    .is('bell_cleared_at', null)
    .order('created_at', { ascending: false })
    .limit(20);

  // Bell badge counts the alerts currently shown in the bell (not yet cleared),
  // not is_read - the bell has its own lifecycle now.
  const unreadCount = (alerts || []).length;

  // Inbox envelope badge: counts ALL unread alerts (is_read = false) for the
  // company, independent of the bell's clear lifecycle. This reflects the
  // Message Center's unread state. Uses status = 'active' to exclude archived.
  const { count: inboxUnreadCountRaw } = await supabase
    .from('alerts')
    .select('*', { count: 'exact', head: true })
    .eq('company_id', company.id)
    .eq('is_read', false)
    .eq('status', 'active');
  const inboxUnreadCount = inboxUnreadCountRaw ?? 0;

  // Newest unread alert ID for the inbox envelope's identity-keyed badge
  // dismissal (2026-10-20 fix: the old count-keyed model stayed dismissed
  // whenever the count repeated a previously clicked value).
  const { data: latestUnreadAlert } = await supabase
    .from('alerts')
    .select('id')
    .eq('company_id', company.id)
    .eq('is_read', false)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1);
  const latestUnreadAlertId = (latestUnreadAlert as { id: string }[] | null)?.[0]?.id ?? null;

  // Per-user Chat Assistant visibility preference (default ON). When false the
  // widget renders nothing. Read directly here (not in the shared profile
  // selector) to avoid touching getCurrentProfile's broad usage.
  // LEGACY_Q_ENABLED=false (owner 2026-10-17): skip the query entirely - the
  // legacy Q widget never mounts while the kill switch is off.
  let assistantEnabled = false;
  if (LEGACY_Q_ENABLED) {
    const { data: assistantPref } = await supabase
      .from('users')
      .select('assistant_enabled')
      .eq('id', profile.id)
      .maybeSingle();
    assistantEnabled = (assistantPref as { assistant_enabled?: boolean } | null)?.assistant_enabled ?? true;
  }

  // Smart Assistant: subscription-gated (owner 2026-10-17) - custom plans
  // that include the Assistant product, plus demos and admin overrides.
  // Conversations + config are fetched here so the embedded ChatClient has
  // its initial state server-side.
  const smartAssistantOn = await smartAssistantFeatureAvailable(supabase, company.id);
  let smartAssistantProps: {
    conversations: { id: string; title: string | null; last_active_at: string }[];
    name: string;
    greeting: string;
  } | null = null;
  if (smartAssistantOn) {
    const [{ data: saConfig }, { data: saConvos }] = await Promise.all([
      supabase
        .from('assistant_configs')
        .select('name, greeting, enabled')
        .eq('company_id', company.id)
        .maybeSingle(),
      supabase
        .from('smart_assistant_conversations')
        .select('id, title, last_active_at')
        .order('last_active_at', { ascending: false })
        .limit(50),
    ]);
    smartAssistantProps = {
      conversations: (saConvos ?? []) as { id: string; title: string | null; last_active_at: string }[],
      name: saConfig?.enabled === false ? 'Assistant (disabled)' : (saConfig?.name ?? 'Smart Assistant'),
      greeting: (saConfig as { greeting?: string } | null)?.greeting ?? '',
    };
  }

  // Demo-first activation nudges (owner 2026-11-13): one-time pricing and
  // first-quote modals for accounts that came through the welcome flow.
  // Real workspaces only - demo sandboxes never see them.
  let onboardingNudges: ReactNode | null = null;
  if (!demoContext) {
    const [{ count: onboardingQuoteCount }, freeWorkspace] = await Promise.all([
      supabase.from('quotes').select('id', { count: 'exact', head: true }).eq('company_id', company.id),
      isFreeWorkspaceCompany(company.id),
    ]);
    if (freeWorkspace) {
      const nudgeState = await loadOnboardingNudgeState(
        company.id,
        entitlements.componentCount,
        onboardingQuoteCount ?? 0,
      );
      if (nudgeState.active) {
        onboardingNudges = (
          <OnboardingNudges
            workspaceSlug={slug}
            firstVisitAt={nudgeState.firstVisitAt}
            companyCreatedAt={nudgeState.companyCreatedAt}
            componentCount={nudgeState.componentCount}
            quoteCount={nudgeState.quoteCount}
            pricingShown={nudgeState.pricingNudgeShown}
            quoteShown={nudgeState.quoteNudgeShown}
          />
        );
      }
    }
  }

  // Global announcement banner (admin-controlled, localStorage dismissal)
  const announcement = await getAnnouncement();

  // Impersonation overlay: profile was fetched above, cached per request

  return (
    <HelpDrawerProvider>
      {!demoContext && process.env.PWA_PUSH_ENABLED === 'true' && <PushSessionBridge />}
      <HelpDrawerPanel />
      {onboardingNudges}
      <HelpDrawerLayout>
        <QcAppShell
          workspaceSlug={slug}
          userId={profile.id}
          companyName={company.name || 'Workspace'}
          entitlements={{ features: entitlements.features }}
          isSupplier={(company as { is_supplier?: boolean }).is_supplier ?? false}
          assistantAvailable={!!smartAssistantOn}
          intelligenceAvailable={!demoContext && ['owner','admin'].includes(profile.role) && !('isImpersonating' in profile) && !('isBeingImpersonated' in profile) && intelligenceAccessEnabled(company.id,shellHost,entitlements.intelligenceJobsLimit)}
          notices={<>
            {demoContext && <DemoExperience sessionId={demoContext.sessionId} workspaceSlug={slug} expiresAt={demoContext.expiresAt} initialState={demoContext.tutorialState} />}
            {announcement && <GlobalAnnouncementBanner config={announcement} />}
            {!demoContext && <QuotaBanner workspaceSlug={slug} />}
            {'isImpersonating' in profile && profile.isImpersonating && (
              <ImpersonationBanner adminEmail={profile.impersonationAdminEmail ?? null} targetEmail={profile.email} />
            )}
            {'isBeingImpersonated' in profile && profile.isBeingImpersonated && <UserImpersonationBanner />}
          </>}
          entitlementBanner={<EntitlementBanner entitlements={entitlements} workspaceSlug={slug} />}
          demoToggle={demoToggle}
          bell={<AlertBell initialAlerts={alerts || []} initialUnreadCount={unreadCount} workspaceSlug={slug} userId={profile.id} />}
          inbox={<InboxLink workspaceSlug={slug} userId={profile.id} unreadCount={inboxUnreadCount} latestUnreadAlertId={latestUnreadAlertId} />}
          help={<HelpDrawerTrigger />}
          logout={<LogoutButton className="qc-button qc-shell-logout-button" />}
          assistant={demoContext && demoContext.tutorialState.chapter !== 'smart-assistant' && demoContext.tutorialState.chapter !== 'complete' ? (
            null
          ) : smartAssistantProps ? (
            <SmartAssistantLauncher workspaceSlug={slug} initialConversations={smartAssistantProps.conversations}
              assistantName={smartAssistantProps.name} greeting={smartAssistantProps.greeting} />
          ) : LEGACY_Q_ENABLED ? (
            <AssistantWidget userId={profile.id} companyId={company.id}
              trade={(company as { default_trade?: string }).default_trade ?? 'roofing'} enabled={assistantEnabled} />
          ) : null}
        >
          {children}
        </QcAppShell>
      </HelpDrawerLayout>
    </HelpDrawerProvider>
  );
}
