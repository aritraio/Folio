import React, { useState, useRef } from 'react';
import {
  User,
  Palette,
  Database,
  Download,
  Upload,
  Trash2,
  Info,
  Eraser,
  Lock,
  ShieldAlert,
  RotateCcw,
} from 'lucide-react';
import { useData } from '@/contexts/DataContext';
import {
  saveSettings,
  exportAllData,
  downloadBackup,
  downloadTextFile,
  importData,
  resetToDemo,
  eraseAllData,
  exportRawWorkspace,
  resetCorruptSection,
  notifySettingsUpdated,
} from '@/services/storage';
import { snapshotWorkspace, restoreWorkspace } from '@/services/workspace';
import { MAX_BACKUP_BYTES, validateBackup } from '@/services/validation';
import { encryptBackupText, decryptBackupText, isEncryptedBackup } from '@/services/crypto';
import { CURRENCIES } from '@/constants/finance';
import { Input, Select, Button, ConfirmDialog, Modal } from '@/components/ui';

export default function SettingsPage() {
  const { settings, accounts, storageIssues = [], quota, refresh } = useData();
  const [isResetDialogOpen, setIsResetDialogOpen] = useState(false);
  const [isEraseDialogOpen, setIsEraseDialogOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState(null);
  const [importPassphrase, setImportPassphrase] = useState('');
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [undoSnapshot, setUndoSnapshot] = useState(null);
  const [alertMsg, setAlertMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef(null);

  const showAlert = (type, text, canUndo = false) => {
    setAlertMsg({ type, text, canUndo });
  };

  const handleChange = (key, value) => {
    try {
      saveSettings({ [key]: value });
      refresh();
      showAlert('success', 'Settings updated successfully.');
    } catch (err) {
      showAlert('error', err.message || 'Could not save settings (storage may be full).');
    }
  };

  const handleExport = async ({ shareSafe = false, encrypted = false } = {}) => {
    try {
      if (encrypted) {
        const plain = exportAllData({ shareSafe });
        const cipherJson = await encryptBackupText(plain, exportPassphrase);
        const name = `folio_encrypted_backup_${new Date().toISOString().split('T')[0]}.json`;
        downloadTextFile(cipherJson, name, 'application/json');
        setExportPassphrase('');
        showAlert('success', `Encrypted backup downloaded (${name}).`);
      } else {
        const name = downloadBackup(undefined, { shareSafe });
        showAlert(
          'success',
          shareSafe
            ? `Share-safe backup downloaded (${name}). Person tags, notes, and account numbers were redacted.`
            : `Backup downloaded (${name}).`
        );
      }
    } catch (err) {
      showAlert('error', err.message || 'Failed to export data.');
    }
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = null;

    if (file.size > MAX_BACKUP_BYTES) {
      showAlert(
        'error',
        `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Maximum backup size is 5 MB.`
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const rawText = String(event.target?.result || '');
      try {
        const parsed = JSON.parse(rawText);
        if (isEncryptedBackup(parsed)) {
          setImportPassphrase('');
          setPendingImport({
            fileName: file.name,
            rawText,
            encrypted: true,
            summary: null,
          });
          return;
        }
        const check = validateBackup(parsed);
        if (!check.ok) {
          throw new Error(
            `Invalid backup: ${check.errors.slice(0, 3).join('; ')}${check.errors.length > 3 ? ` (+${check.errors.length - 3} more)` : ''}`
          );
        }
        setPendingImport({
          fileName: file.name,
          rawText,
          encrypted: false,
          summary: {
            transactions: parsed.transactions?.length || 0,
            accounts: parsed.accounts?.length || 0,
            budgets: parsed.budgets?.length || 0,
            investments: parsed.investments?.length || 0,
          },
        });
      } catch (err) {
        showAlert('error', err.message || 'Failed to read backup file. Invalid JSON.');
      }
    };
    reader.onerror = () => showAlert('error', 'Could not read the selected file.');
    reader.readAsText(file);
  };

  const handleConfirmImport = async (e) => {
    e?.preventDefault();
    if (!pendingImport || busy) return;
    setBusy(true);
    try {
      let jsonToImport = pendingImport.rawText;
      if (pendingImport.encrypted) {
        jsonToImport = await decryptBackupText(pendingImport.rawText, importPassphrase);
      }
      const parsed = JSON.parse(jsonToImport);
      const previous = snapshotWorkspace();
      importData(jsonToImport);
      setUndoSnapshot(previous);
      setPendingImport(null);
      setImportPassphrase('');
      refresh();
      const counts = [
        `${parsed.transactions?.length || 0} transactions`,
        `${parsed.accounts?.length || 0} accounts`,
        `${parsed.budgets?.length || 0} budgets`,
      ].join(', ');
      showAlert('success', `Imported ${counts} from ${pendingImport.fileName}.`, true);
    } catch (err) {
      showAlert('error', err.message || 'Failed to import data.');
    } finally {
      setBusy(false);
    }
  };

  const handleUndoImport = () => {
    if (!undoSnapshot) return;
    try {
      restoreWorkspace(undoSnapshot);
      notifySettingsUpdated();
      setUndoSnapshot(null);
      refresh();
      showAlert('success', 'Import undone. Previous workspace restored.');
    } catch (err) {
      showAlert('error', err.message || 'Could not undo import.');
    }
  };

  const handleResetDemo = () => {
    const ok = resetToDemo();
    setIsResetDialogOpen(false);
    if (ok) {
      setUndoSnapshot(null);
      refresh();
      showAlert('success', 'Workspace reset to demo data.');
    } else {
      showAlert('error', 'Could not reset workspace.');
    }
  };

  const handleErase = () => {
    const ok = eraseAllData();
    setIsEraseDialogOpen(false);
    if (ok) {
      setUndoSnapshot(null);
      refresh();
      showAlert('success', 'All local data erased. Workspace is now empty.');
    } else {
      showAlert('error', 'Could not erase local data.');
    }
  };

  const getInitials = (name) => {
    if (!name) return 'U';
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  const accountOptions = [
    { value: '', label: 'None' },
    ...accounts.map((a) => ({ value: a.id, label: a.name })),
  ];

  const quotaKB = quota ? Math.round(quota.sizeBytes / 1024) : 0;
  const quotaPct = quota ? Math.min(100, Math.round(quota.ratio * 100)) : 0;

  return (
    <div className="space-y-6 pb-12">
      <div>
        <p className="label mb-1 font-mono">Preferences</p>
        <h1 className="heading-lg text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]">
          Settings
        </h1>
      </div>

      {alertMsg && (
        <div
          role={alertMsg.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded text-sm font-medium font-mono border flex flex-wrap items-center justify-between gap-3 ${
            alertMsg.type === 'success'
              ? 'bg-[rgba(0,184,148,0.12)] text-[var(--color-positive)] dark:text-[var(--color-positive)] border-[#00b894]/30'
              : 'bg-[rgba(255,107,107,0.12)] text-[var(--color-negative)] dark:text-[var(--color-negative)] border-[#ff6b6b]/30'
          }`}
        >
          <span>{alertMsg.text}</span>
          <div className="flex items-center gap-2">
            {alertMsg.canUndo && undoSnapshot && (
              <Button variant="secondary" size="sm" onClick={handleUndoImport} icon={<RotateCcw size={14} />}>
                Undo import
              </Button>
            )}
            <button
              type="button"
              className="v-text-link text-xs"
              onClick={() => setAlertMsg(null)}
              aria-label="Dismiss notification"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {storageIssues.length > 0 && (
        <div
          role="alert"
          className="p-4 rounded text-sm border border-[#ff6b6b]/40 bg-[rgba(255,107,107,0.1)] space-y-2"
        >
          <div className="flex items-center gap-2 font-medium text-[var(--color-negative)]">
            <ShieldAlert className="w-4 h-4" aria-hidden="true" />
            Some stored records could not be read cleanly ({storageIssues.map((i) => i.key).join(', ')}).
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                downloadTextFile(
                  exportRawWorkspace(),
                  `folio_raw_recovery_${new Date().toISOString().split('T')[0]}.json`
                )
              }
            >
              Download raw data
            </Button>
            {storageIssues.map((issue) => (
              <Button
                key={issue.key}
                variant="destructive"
                size="sm"
                onClick={() => {
                  resetCorruptSection(issue.key);
                  refresh();
                }}
              >
                Reset {issue.key}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* ── Profile Section ── */}
      <section className="card p-6 md:p-8" aria-labelledby="settings-profile">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded border border-[var(--color-border)] dark:border-[var(--color-border)] bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-tertiary)] flex items-center justify-center">
            <User
              className="w-5 h-5 text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
              aria-hidden="true"
            />
          </div>
          <div>
            <h2
              id="settings-profile"
              className="heading-sm text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
            >
              Profile
            </h2>
            <p className="text-xs text-[var(--color-text-tertiary)]">
              Active user profile details. Switch sample profiles using the header selector. These are local
              demo profiles, not authenticated accounts.
            </p>
          </div>
        </div>
        <div className="flex flex-col md:flex-row gap-8 items-start">
          <div
            className="w-20 h-20 rounded bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] dark:bg-[var(--color-bg-secondary)] dark:text-[var(--color-text-primary)] flex items-center justify-center text-2xl font-mono font-bold shrink-0"
            aria-hidden="true"
          >
            {getInitials(settings.userName)}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-2xl">
            <Input
              label="Display Name"
              value={settings.userName || ''}
              maxLength={40}
              onChange={(e) => handleChange('userName', e.target.value)}
            />
            <Input
              label="Email Address"
              type="email"
              value={settings.email || ''}
              maxLength={80}
              onChange={(e) => handleChange('email', e.target.value)}
            />
          </div>
        </div>
      </section>

      <section className="card p-6 md:p-8" aria-labelledby="settings-prefs">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded border border-[var(--color-border)] dark:border-[var(--color-border)] bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-tertiary)] flex items-center justify-center">
            <Palette
              className="w-5 h-5 text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
              aria-hidden="true"
            />
          </div>
          <h2
            id="settings-prefs"
            className="heading-sm text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
          >
            Preferences
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-4xl">
          <Select
            label="Currency Display"
            value={settings.currency || 'INR'}
            onChange={(e) => handleChange('currency', e.target.value)}
            options={Object.values(CURRENCIES).map((c) => ({ value: c.code, label: c.label }))}
            hint="Display symbol only — amounts are not converted"
          />
          <Select
            label="Theme"
            value={settings.theme || 'system'}
            onChange={(e) => handleChange('theme', e.target.value)}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'system', label: 'System Default' },
            ]}
          />
          <Select
            label="Default Account"
            value={settings.defaultAccount || ''}
            onChange={(e) => handleChange('defaultAccount', e.target.value)}
            options={accountOptions}
            hint="For new transactions"
          />
        </div>
      </section>

      <section className="card p-6 md:p-8" aria-labelledby="settings-data">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded border border-[var(--color-border)] dark:border-[var(--color-border)] bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-tertiary)] flex items-center justify-center">
              <Database
                className="w-5 h-5 text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
                aria-hidden="true"
              />
            </div>
            <div>
              <h2
                id="settings-data"
                className="heading-sm text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
              >
                Data Management
              </h2>
              <p className="text-xs text-[var(--color-text-tertiary)]">
                Local storage used: {quotaKB} KB ({quotaPct}% of 5 MB typical browser quota)
                {quota?.isNearLimit ? ' — near limit, consider exporting and archiving old entries' : ''}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-5xl">
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]">
              Export Data
            </h3>
            <p className="text-xs text-[var(--color-text-tertiary)] leading-relaxed">
              Backups contain readable personal records unless encrypted or redacted.
            </p>
            <Button variant="secondary" onClick={() => handleExport()} className="mt-auto justify-center">
              <Download className="w-4 h-4 mr-2" aria-hidden="true" />
              Export JSON
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleExport({ shareSafe: true })}
              className="justify-center"
            >
              Share-safe export
            </Button>
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]">
              Import Data
            </h3>
            <p className="text-xs text-[var(--color-text-tertiary)] leading-relaxed">
              Validates JSON or encrypted Folio backups (max 5 MB) before overwriting local records.
            </p>
            <Button variant="secondary" onClick={handleImportClick} className="mt-auto justify-center">
              <Upload className="w-4 h-4 mr-2" aria-hidden="true" />
              Import JSON
            </Button>
            <input
              type="file"
              accept=".json,application/json"
              aria-label="Import backup JSON file"
              className="hidden"
              ref={fileInputRef}
              onChange={handleFileChange}
            />
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]">
              Reset to Demo
            </h3>
            <p className="text-xs text-[var(--color-text-tertiary)] leading-relaxed">
              Wipe current data and restore the demo dataset. Optionally download a backup first.
            </p>
            <Button
              variant="secondary"
              onClick={() => setIsResetDialogOpen(true)}
              className="mt-auto justify-center"
            >
              <Database className="w-4 h-4 mr-2" aria-hidden="true" />
              Reset Demo
            </Button>
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-[var(--color-negative)] dark:text-[var(--color-negative)]">
              Erase Everything
            </h3>
            <p className="text-xs text-[var(--color-text-tertiary)] leading-relaxed">
              Permanently delete all data with no re-seed. App shows empty states.
            </p>
            <Button
              variant="destructive"
              onClick={() => setIsEraseDialogOpen(true)}
              className="mt-auto justify-center"
            >
              <Trash2 className="w-4 h-4 mr-2" aria-hidden="true" />
              Erase Data
            </Button>
          </div>
        </div>

        <div className="mt-6 pt-6 border-t border-[var(--color-border)] max-w-xl space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
            <Lock className="w-4 h-4" aria-hidden="true" />
            Encrypted Backup (AES-256-GCM)
          </div>
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <Input
                label="Backup passphrase (8+ chars)"
                type="password"
                placeholder="Never stored or sent"
                value={exportPassphrase}
                onChange={(e) => setExportPassphrase(e.target.value)}
              />
            </div>
            <Button
              variant="secondary"
              disabled={exportPassphrase.length < 8}
              onClick={() => handleExport({ encrypted: true })}
            >
              <Lock className="w-4 h-4 mr-2" aria-hidden="true" />
              Export Encrypted
            </Button>
          </div>
        </div>
      </section>

      <section className="card p-6 md:p-8" aria-labelledby="settings-about">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded border border-[var(--color-border)] dark:border-[var(--color-border)] bg-[var(--color-bg-tertiary)] dark:bg-[var(--color-bg-tertiary)] flex items-center justify-center">
            <Info
              className="w-5 h-5 text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
              aria-hidden="true"
            />
          </div>
          <h2
            id="settings-about"
            className="heading-sm text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)]"
          >
            About
          </h2>
        </div>
        <div className="flex flex-col gap-1 text-sm text-[var(--color-text-secondary)] dark:text-[var(--color-text-secondary)]">
          <p className="font-medium text-[var(--color-text-primary)] dark:text-[var(--color-text-primary)] mb-1 font-mono">
            FOLIO — Your money, in focus
          </p>
          <p className="font-mono text-xs">Version 2.0.0 · Isolated V2 storage · Local-first</p>
          <p>A personal finance dashboard built with React + Vite.</p>
          <p className="mt-2 text-xs flex items-center gap-1 font-mono">
            <Eraser className="w-3 h-3" aria-hidden="true" /> Backups include a schema version for safe
            restores.
          </p>
        </div>
      </section>

      <Modal
        isOpen={!!pendingImport}
        onClose={() => {
          setPendingImport(null);
          setImportPassphrase('');
        }}
        title="Confirm backup import"
        size="sm"
      >
        {pendingImport && (
          <form onSubmit={handleConfirmImport} className="space-y-4">
            <p className="text-sm text-[var(--color-text-secondary)]">
              Importing <strong>{pendingImport.fileName}</strong> will replace your active workspace data.
            </p>
            {pendingImport.summary && (
              <p className="text-xs font-mono text-[var(--color-text-tertiary)]">
                Contains: {pendingImport.summary.transactions} transactions, {pendingImport.summary.accounts}{' '}
                accounts, {pendingImport.summary.budgets} budgets, {pendingImport.summary.investments}{' '}
                investments.
              </p>
            )}
            {pendingImport.encrypted && (
              <Input
                label="Backup passphrase"
                type="password"
                required
                value={importPassphrase}
                onChange={(e) => setImportPassphrase(e.target.value)}
              />
            )}
            <div className="flex flex-col gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => downloadBackup()}
                icon={<Download size={14} />}
              >
                Download current backup first
              </Button>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setPendingImport(null);
                    setImportPassphrase('');
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={busy || (pendingImport.encrypted && !importPassphrase)}
                >
                  {busy ? 'Importing…' : 'Import Backup'}
                </Button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={isResetDialogOpen}
        onClose={() => setIsResetDialogOpen(false)}
        onConfirm={handleResetDemo}
        title="Reset to demo data?"
        message="Current data will be replaced with the demo dataset."
        confirmLabel="Yes, Reset"
        variant="primary"
      >
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => downloadBackup()}
          icon={<Download size={14} />}
        >
          Download backup first
        </Button>
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={isEraseDialogOpen}
        onClose={() => setIsEraseDialogOpen(false)}
        onConfirm={handleErase}
        title="Erase everything?"
        message="This permanently deletes all transactions, accounts, budgets and investments with no re-seed."
        confirmLabel="Yes, Erase Data"
      >
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => downloadBackup()}
          icon={<Download size={14} />}
        >
          Download backup first
        </Button>
      </ConfirmDialog>
    </div>
  );
}
