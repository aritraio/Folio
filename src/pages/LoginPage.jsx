import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Cloud, Download, Upload, LogOut, Lock } from 'lucide-react';
import { PageHeading, Panel } from '@/components/ui/WorkspaceUI';
import { api, cloudStatus } from '@/services/cloud';
import { snapshotWorkspace, snapshotWorkspaceForCloud, restoreWorkspace } from '@/services/workspace';
import {
  downloadBackup,
  notifySettingsUpdated,
  migrateWorkspaceSnapshot,
  saveSyncMeta,
  getSyncMeta,
} from '@/services/storage';
import { validateWorkspaceSnapshot } from '@/services/validation';
import { encryptBackupText, decryptBackupText, isEncryptedBackup } from '@/services/crypto';
import { useData } from '@/contexts/DataContext';

export default function LoginPage() {
  const { transactions, accounts, budgets, refresh } = useData();
  const [status, setStatus] = useState(null),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [cloudPassphrase, setCloudPassphrase] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [revision, setRevision] = useState(null),
    [confirm, setConfirm] = useState(''),
    [conflict, setConflict] = useState(false);

  useEffect(() => {
    cloudStatus()
      .then(setStatus)
      .catch(() => setStatus({ configured: false }));
  }, []);

  const syncMeta = getSyncMeta();
  const cloudPayload = snapshotWorkspaceForCloud();
  const cloudBytes = JSON.stringify(cloudPayload).length;

  async function run(action, { force = false } = {}) {
    setBusy(true);
    setError('');
    setNotice('');
    setConflict(false);
    try {
      if (action === 'login' || action === 'signup') {
        const result = await api(`auth/${action}`, {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setPassword('');
        setStatus(await cloudStatus());
        setNotice(result.message || 'Signed in. Your local workspace has not been uploaded.');
      }
      if (action === 'logout') {
        await api('auth/logout', { method: 'POST', body: '{}' });
        setStatus(await cloudStatus());
        setRevision(null);
        setNotice('Signed out. Local records remain on this device.');
      }
      if (action === 'check') {
        const result = await api('workspace');
        setRevision(result.revision);
        setNotice(
          result.revision
            ? `Cloud backup found (rev ${result.revision}). You can now replace or restore it.`
            : 'No cloud backup yet. You can create your first backup.'
        );
      }
      if (action === 'upload') {
        let targetRev = revision;
        if (force) {
          const latest = await api('workspace');
          targetRev = latest.revision;
        }
        let payload = snapshotWorkspaceForCloud();
        if (cloudPassphrase) {
          const encrypted = await encryptBackupText(JSON.stringify(payload), cloudPassphrase);
          payload = { folio_encrypted_blob: encrypted };
        }
        const result = await api('workspace', {
          method: 'PUT',
          body: JSON.stringify({ revision: targetRev, data: payload }),
        });
        setRevision(result.revision);
        saveSyncMeta({ lastSyncedAt: new Date().toISOString(), revision: result.revision });
        setNotice('Workspace backed up to your account. Changes remain local until you back up again.');
      }
      if (action === 'restore') {
        const result = await api('workspace');
        if (!result.data) throw new Error('There is no cloud backup to restore.');

        let rawSnapshot = result.data;
        if (rawSnapshot.folio_encrypted_blob) {
          const envelope = JSON.parse(rawSnapshot.folio_encrypted_blob);
          if (isEncryptedBackup(envelope)) {
            if (!cloudPassphrase) {
              throw new Error('This cloud backup is encrypted. Enter your passphrase above to restore.');
            }
            const plain = await decryptBackupText(envelope, cloudPassphrase);
            rawSnapshot = JSON.parse(plain);
          }
        }

        const migrated = migrateWorkspaceSnapshot(rawSnapshot);
        const check = validateWorkspaceSnapshot(migrated, { allowProfiles: false });
        if (!check.ok) {
          throw new Error(`Cloud backup did not pass validation: ${check.errors.slice(0, 2).join('; ')}`);
        }

        const previous = snapshotWorkspace();
        try {
          restoreWorkspace(migrated);
          saveSyncMeta({ lastSyncedAt: new Date().toISOString(), revision: result.revision });
          notifySettingsUpdated();
          refresh();
        } catch (applyErr) {
          restoreWorkspace(previous);
          notifySettingsUpdated();
          refresh();
          throw applyErr;
        }

        setRevision(result.revision);
        setNotice('Cloud backup restored (all active workspace records replaced).');
        setConfirm('');
      }
      if (action === 'delete') {
        await api('workspace', { method: 'DELETE', body: '{}' });
        setRevision(0);
        setNotice('Cloud backup deleted. Your local workspace is unchanged.');
        setConfirm('');
      }
    } catch (e) {
      if (e.message?.toLowerCase().includes('changed') || e.status === 409) {
        setConflict(true);
      }
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v-stack">
      <PageHeading
        title="Your space, across devices."
        description="An optional cloud account. Local mode always remains available."
      />
      <div className="v-auth-layout">
        <div className="v-auth-pitch">
          <ShieldCheck size={30} aria-hidden="true" />
          <h2>
            Less money admin.
            <br />
            More living.
          </h2>
          <p>
            Keep control of what you share. Your local records are uploaded only when you choose to back them
            up (demo snapshots are excluded). The assistant’s AI mode needs a signed-in account.
          </p>
          <p className="v-caption">
            Local storage is not encrypted. Sign-in protects server access; optionally add a passphrase below
            for end-to-end encrypted cloud snapshots.
          </p>
        </div>
        <Panel>
          {error && (
            <p className="v-error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="v-notice" role="status">
              {notice}
            </p>
          )}
          {!status ? (
            <p role="status">Checking cloud availability…</p>
          ) : !status.configured ? (
            <>
              <Cloud size={28} aria-hidden="true" />
              <h2 className="mt-4">Cloud services haven’t been connected yet.</h2>
              <p className="v-muted mt-4">
                This build works locally. The managed sign-in, cloud backup and AI endpoints need server
                configuration before they can be used.
              </p>
              <Link to="/" className="v-button v-primary mt-5">
                Continue with local workspace
              </Link>
            </>
          ) : status.user ? (
            <div className="v-form">
              <h2>Signed in as {status.user.email}</h2>
              <p className="v-caption">
                Payload preview: {accounts.length} accounts, {transactions.length} transactions,{' '}
                {budgets.length} budgets (~{Math.max(1, Math.round(cloudBytes / 1024))} KB).
                {syncMeta?.lastSyncedAt
                  ? ` Last synced ${syncMeta.lastSyncedAt.slice(0, 16).replace('T', ' ')} (rev ${syncMeta.revision}).`
                  : ' Not backed up yet.'}
              </p>
              <label className="v-field">
                <span className="flex items-center gap-1.5">
                  <Lock size={14} aria-hidden="true" /> Optional encryption passphrase (8+ chars)
                </span>
                <input
                  type="password"
                  placeholder="Leave blank for standard server storage"
                  value={cloudPassphrase}
                  onChange={(e) => setCloudPassphrase(e.target.value)}
                />
              </label>
              <button disabled={busy} className="v-button" onClick={() => run('check')}>
                Check cloud backup
              </button>
              <button
                disabled={busy || revision === null}
                className="v-button v-primary"
                onClick={() => run('upload')}
              >
                <Upload size={16} aria-hidden="true" />
                Back up this workspace
              </button>
              {conflict && (
                <div className="v-notice">
                  <p>Cloud backup has a newer revision from another device.</p>
                  <div className="v-actions mt-2">
                    <button
                      disabled={busy}
                      className="v-button v-primary"
                      onClick={() => run('upload', { force: true })}
                    >
                      Keep local &amp; overwrite cloud
                    </button>
                    <button disabled={busy} className="v-button" onClick={() => setConfirm('restore')}>
                      Use cloud backup
                    </button>
                  </div>
                </div>
              )}
              <button disabled={busy} className="v-button" onClick={() => setConfirm('restore')}>
                <Download size={16} aria-hidden="true" />
                Restore cloud backup
              </button>
              <button disabled={busy} className="v-button v-destructive" onClick={() => setConfirm('delete')}>
                Delete cloud backup
              </button>
              {confirm && (
                <div className="v-notice">
                  <p>
                    {confirm === 'restore'
                      ? 'Replace all local workspace records with the cloud snapshot?'
                      : 'Delete your cloud snapshot permanently? Your local records remain.'}
                  </p>
                  <div className="v-actions mt-3">
                    {confirm === 'restore' && (
                      <button type="button" className="v-button" onClick={() => downloadBackup()}>
                        <Download size={14} aria-hidden="true" />
                        Download local backup first
                      </button>
                    )}
                    <button disabled={busy} className="v-button v-primary" onClick={() => run(confirm)}>
                      Confirm {confirm}
                    </button>
                    <button className="v-button" onClick={() => setConfirm('')}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              <button disabled={busy} className="v-text-link" onClick={() => run('logout')}>
                <LogOut size={16} aria-hidden="true" />
                Sign out
              </button>
            </div>
          ) : (
            <form
              className="v-form"
              onSubmit={(e) => {
                e.preventDefault();
                run('login');
              }}
            >
              <h2>Make yourself at home.</h2>
              <label className="v-field">
                Email address
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="v-field">
                Password
                <input
                  type="password"
                  autoComplete="current-password"
                  minLength={8}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button className="v-button v-primary" disabled={busy}>
                {busy ? 'Please wait…' : 'Sign in'}
              </button>
              <button
                type="button"
                className="v-button"
                disabled={busy || password.length < 8 || !email}
                onClick={() => run('signup')}
              >
                Create account
              </button>
              <p className="v-caption">
                Account creation uses your configured managed authentication service. Check your email for
                verification. Passwords are never saved in the browser.
              </p>
              <Link className="v-text-link" to="/">
                Continue locally without an account
              </Link>
            </form>
          )}
        </Panel>
      </div>
    </div>
  );
}
