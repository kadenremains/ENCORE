import { useApp } from '../store';
import { type SettingsTab, routePath } from '../router';
import { APP_VERSION } from '../lib/changelog';
import { useCloud } from '../lib/cloud';
import { CleanupTab } from './Cleanup';
import { useOpenMismatches } from './MismatchLinks';
import { RulesTab } from './Rules';
import { DataTab } from './settings/Data';
import { AlbumsTab, ImagesTab } from './settings/AlbumsImages';
import { StatsTab } from './settings/Stats';
import { AboutTab } from './settings/About';
import { AppearanceTab } from './settings/Appearance';
import { Changelog } from './settings/Changelog';
import { AccountTab } from './settings/Account';
import { OwnerTab } from './settings/Owner';

const TABS: { id: SettingsTab; label: string; icon: string; desc: string }[] = [
  { id: 'account', label: 'Account & sync', icon: '◉', desc: 'Last.fm, devices, API key' },
  { id: 'stats', label: 'Stats', icon: '≡', desc: 'Breaks, comparisons, clock' },
  { id: 'albums', label: 'Albums & singles', icon: '▣', desc: 'One-song releases, album artists' },
  { id: 'cleanup', label: 'Clean up', icon: '⌥', desc: 'Mismatched scrobbles' },
  { id: 'rules', label: 'Rules', icon: '≈', desc: 'Rename by pattern (regex)' },
  { id: 'images', label: 'Images', icon: '◩', desc: 'Artwork and your pictures' },
  { id: 'appearance', label: 'Appearance', icon: '◐', desc: 'Palette, accent, text size' },
  { id: 'data', label: 'Data & storage', icon: '⛁', desc: 'Backups, history, caches' },
  { id: 'about', label: 'About', icon: 'ⓘ', desc: 'Version, sources, shortcuts' },
  { id: 'whatsnew', label: 'What’s new', icon: '✦', desc: `Version ${APP_VERSION}` },
  { id: 'owner', label: 'Owner', icon: '⌘', desc: 'Who uses Encore, and every change' },
];

export function Settings({ tab, q }: { tab: SettingsTab; q?: string }) {
  const owner = useCloud((s) => s.owner);
  // owners get the Owner tab (stats + the full history); everyone else gets What's new in that slot
  const tabs = TABS.filter((t) => (owner ? t.id !== 'whatsnew' : t.id !== 'owner'));
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];
  return (
    <div className="page settings">
      <div className="page-head">
        <div>
          <div className="eyebrow">{current.desc}</div>
          <h1 className="page-title">Settings</h1>
        </div>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {tabs.map((t) => (
            <a key={t.id} href={routePath({ name: 'settings', tab: t.id })} aria-current={t.id === current.id ? 'page' : undefined}>
              <span className="settings-nav-icon" aria-hidden>
                {t.icon}
              </span>
              {t.label}
              {t.id === 'cleanup' && <CleanupCount />}
            </a>
          ))}
        </nav>
        <div className="settings-body">
          {current.id === 'account' && <AccountTab />}
          {current.id === 'stats' && <StatsTab />}
          {current.id === 'albums' && <AlbumsTab />}
          {current.id === 'cleanup' && <CleanupTab key={q ?? ''} q={q} />}
          {current.id === 'rules' && <RulesTab />}
          {current.id === 'images' && <ImagesTab />}
          {current.id === 'appearance' && <AppearanceTab />}
          {current.id === 'data' && <DataTab />}
          {current.id === 'about' && <AboutTab />}
          {current.id === 'whatsnew' && <Changelog />}
          {current.id === 'owner' && <OwnerTab />}
        </div>
      </div>
    </div>
  );
}

function CleanupCount() {
  const n = (useOpenMismatches()?.length ?? 0) + (useApp((s) => s.lib?.garbled?.length) ?? 0);
  return n ? <span className="settings-nav-count">{n > 999 ? '999+' : n}</span> : null;
}
