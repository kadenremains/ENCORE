import { useState } from 'react';
import { Logo } from '../../ui/Logo';
import { APP_VERSION } from '../../lib/changelog';
import { buildId, checkForUpdate } from '../../lib/updates';
import { Group, Row } from './parts';

/* Settings → About. */

export function AboutTab() {
  const [upd, setUpd] = useState<string | null>(null);
  return (
    <>
      <Group title="Encore">
        <div className="about-head">
          <Logo />
          <div>
            <div className="profile-name">Encore</div>
            <div className="muted small">Your Last.fm stats, plus wrappeds for any time range.</div>
            <div className="muted small mono">
              Version {APP_VERSION} · build {buildId()}
            </div>
          </div>
        </div>
        <Row label="Updates" hint="New versions load by themselves when you open the app.">
          <button
            className="btn"
            onClick={async () => {
              setUpd('Checking…');
              const r = await checkForUpdate();
              setUpd(r === 'latest' ? "You're on the latest version." : r === 'updating' ? 'Updating…' : r === 'offline' ? "Couldn't reach the server." : 'Development build.');
            }}
          >
            Check for updates
          </button>
          {upd && <span className="muted small">{upd}</span>}
        </Row>
      </Group>
      <Group title="Privacy" right={<a className="small" href="https://github.com/kadenremains/ENCORE/blob/main/PRIVACY.md" target="_blank" rel="noreferrer">Full privacy note ↗</a>}>
        <ul className="about-list small">
          <li>No ads, analytics or tracking cookies. Nothing is sold or shared.</li>
          <li>Your listening history and stats stay on this device.</li>
          <li>Signed in, your synced wrappeds, pictures and settings are encrypted on your device before upload, and the key is kept apart from the database. The server knows your username (and when your Last.fm account was created, so a changed username is still recognised as you), when you last used Encore and how much you store.</li>
          <li>Not signed in, Last.fm requests pass through Encore’s server; only the usernames looked up are noted (with when). Use your own API key to skip the server.</li>
          <li>Friends and people you look up: what Encore downloads about them stays on this device and is deleted a day after you last look. Only your friends list (usernames) syncs.</li>
          <li>Settings → Account → Delete my synced data erases everything the server has for you.</li>
        </ul>
      </Group>
      <Group title="Where things come from">
        <ul className="about-list small">
          <li>
            <b>Scrobbles, profile and album art:</b> Last.fm
          </li>
          <li>
            <b>Artist photos:</b> Deezer
          </li>
          <li>
            <b>Missing covers:</b> Apple Music
          </li>
          <li>
            <b>Every stat</b> is worked out on your device from your downloaded history; nothing about your listening is stored on Encore's server.
          </li>
        </ul>
      </Group>
      <Group title="Wrapped editor shortcuts">
        <ul className="about-list small shortcuts">
          <li>
            <kbd>⌘</kbd>
            <kbd>Z</kbd> undo · <kbd>⇧</kbd>
            <kbd>⌘</kbd>
            <kbd>Z</kbd> redo
          </li>
          <li>
            <kbd>⌘</kbd>
            <kbd>D</kbd> duplicate the selected block
          </li>
          <li>
            <kbd>Delete</kbd> remove it · <kbd>Esc</kbd> deselect
          </li>
          <li>
            <kbd>←</kbd>
            <kbd>→</kbd>
            <kbd>↑</kbd>
            <kbd>↓</kbd> nudge (hold <kbd>⇧</kbd> for bigger steps) · hold <kbd>Alt</kbd> while dragging to turn off snapping
          </li>
          <li>Double-tap text on the canvas to edit it</li>
        </ul>
      </Group>
      <Group title="Source">
        <p className="small">
          <a href="https://github.com/kadenremains/ENCORE" target="_blank" rel="noreferrer">
            github.com/kadenremains/ENCORE
          </a>
        </p>
      </Group>
    </>
  );
}
