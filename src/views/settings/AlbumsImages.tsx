import { useEffect, useState } from 'react';
import { useApp } from '../../store';
import { Toggle } from '../../ui/controls';
import { fmtNum } from '../../render/primitives';
import { setPrefs, usePrefs } from '../../lib/prefs';
import { allOverrides, clearLookupCache, useImagesVersion } from '../../lib/images';
import { getMeta } from '../../lib/db';
import { SinglesSettings } from '../stats/Singles';
import { ImagesManager } from '../ImagesManager';
import { MyPictureControls } from '../../ui/MyPicture';
import { ActionButton, Group, Row, ago } from './parts';

/* Settings → Albums & singles, and Images. */

export function AlbumsTab() {
  const { demo, refreshAlbumGrouping, recheckSingles, lib } = useApp();
  const [groupedAt, setGroupedAt] = useState<number | null>(null);
  useEffect(() => {
    void getMeta<number>('albumArtistsAt').then((t) => setGroupedAt(t ?? null));
  }, [lib]);
  return (
    <>
      <Group title="Singles" right={lib ? <span className="muted small">{fmtNum(lib.singles.filter((x) => x.hidden).length)} treated as singles</span> : undefined}>
        <SinglesSettings />
      </Group>
      {!demo && (
        <Group
          title="Album artists"
          desc="Scrobbles only say who sings a song, but Last.fm files albums under the album artist (compilations, albums where every song features someone else). Encore asks Last.fm how it groups your albums so they're credited the same way."
        >
          <Row label="Refresh album grouping" hint={`Last refreshed ${ago(groupedAt)}. Runs by itself every few days and after edits.`}>
            <ActionButton
              run={async () => {
                await refreshAlbumGrouping();
                setGroupedAt(Date.now());
                return 'Albums regrouped';
              }}
            >
              Refresh now
            </ActionButton>
          </Row>
          <Row label="Ask Last.fm about singles again" hint="Forgets what Last.fm said about every one-song release and checks them all again in the background.">
            <ActionButton
              run={async () => {
                void recheckSingles();
                return 'Checking in the background…';
              }}
            >
              Re-check singles
            </ActionButton>
          </Row>
        </Group>
      )}
    </>
  );
}

export function ImagesTab() {
  const prefs = usePrefs();
  useImagesVersion();
  const custom = allOverrides().filter((o) => !o.key.startsWith('account:')).length;
  return (
    <>
      <Group title="Where pictures come from" desc="Covers come from Last.fm first. When Last.fm has none, Encore looks on Apple Music; artist photos come from Deezer. Anything you upload yourself always wins.">
        <Row label="Look up missing pictures online" hint="Off: only Last.fm’s covers and your own uploads are used; nothing is looked up on Deezer or Apple.">
          <Toggle value={prefs.onlineArt} onChange={(v) => setPrefs({ onlineArt: v })} label="" />
        </Row>
        <Row label="Show pictures in lists" hint="Thumbnails next to every artist, album and song in charts.">
          <Toggle value={prefs.listImages} onChange={(v) => setPrefs({ listImages: v })} label="" />
        </Row>
        <Row label="Look everything up again" hint="Forgets looked-up pictures (not your uploads) so they're fetched fresh, e.g. after an artist changed their photo.">
          <ActionButton run={async () => void (await clearLookupCache())}>Refresh pictures</ActionButton>
        </Row>
      </Group>
      <Group title="My picture" desc="One picture for your account, used by any wrapped whose background is set to “My picture”.">
        <MyPictureControls />
      </Group>
      <Group title="Custom pictures" right={<span className="muted small">{fmtNum(custom)} uploaded</span>}>
        <ImagesManager />
      </Group>
    </>
  );
}
