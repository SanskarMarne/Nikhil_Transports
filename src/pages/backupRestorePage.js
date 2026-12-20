import { clearElement, el } from '../utils/sanitize.js';
import { formatDisplayDate } from '../utils/dates.js';
import { formatBytes } from '../services/pwa/storageManager.js';
import { confirmAction, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';

function triggerBlobDownload(blob, filename) {
  if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') return;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // Ignore cleanup error.
    }
  }, 1000);
}

function formatBackupTypeLabel(type) {
  const map = {
    FULL_ANNUAL_JAN: 'Annual Full (Prev Yr + Jan)',
    FULL_CONSOLIDATED: 'Quarterly Full (YTD)',
    INCREMENTAL: 'Incremental',
    MANUAL_FULL: 'Manual Full',
    PRE_RESTORE_SAFETY: 'Pre-Restore Safety'
  };
  return map[type] || type;
}

export async function renderBackupRestorePage(container, context) {
  const { services } = context;
  const { backupService } = services;

  function promptPasswordModal({ title, description, confirmLabel = 'Continue' }) {
    return new Promise((resolve) => {
      let settled = false;
      const pwIn = el('input', {
        className: 'input',
        attrs: { type: 'password', required: true, autocomplete: 'current-password' }
      });
      let modalCtrl = null;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };

      const form = el(
        'form',
        {
          on: {
            submit: (e) => {
              e.preventDefault();
              modalCtrl?.close();
              finish(pwIn.value);
            }
          }
        },
        [
          description ? el('p', { className: 'form-help', text: description, attrs: { style: 'margin-bottom: 12px;' } }) : null,
          el('div', { className: 'form-field', attrs: { style: 'margin-bottom: 14px;' } }, [
            el('label', { className: 'form-label', text: 'Backup Password *' }),
            pwIn
          ]),
          el('div', { className: 'form-actions' }, [
            el('button', { className: 'btn btn-primary', text: confirmLabel, attrs: { type: 'submit' } }),
            el('button', {
              className: 'btn',
              text: 'Cancel',
              attrs: { type: 'button' },
              on: {
                click: () => {
                  modalCtrl?.close();
                  finish(null);
                }
              }
            })
          ])
        ].filter(Boolean)
      );

      modalCtrl = openModal({
        title,
        content: form,
        maxWidth: '400px',
        onClose: () => finish(null)
      });
      pwIn.focus();
    });
  }

  async function render() {
    clearElement(container);

    const summary = await backupService.getDashboardSummary();
    const { history, lastBackup, nextSchedule, passwordStatus } = summary;

    const backupNowBtn = el('button', {
      className: 'btn btn-primary',
      text: 'Backup Now',
      attrs: { type: 'button' },
      on: {
        click: async () => {
          let pw = '';
          if (passwordStatus.enabled) {
            pw = await promptPasswordModal({
              title: 'Authorize Protected Manual Backup',
              description: 'Enter your configured backup password to create and download this full backup.',
              confirmLabel: 'Create & Download Backup'
            });
            if (pw === null) return;
          }
          try {
            const res = await backupService.createManualBackup({ password: pw });
            triggerBlobDownload(res.blob, res.filename);
            showToast(`Created and downloaded ${res.filename} (${res.historyEntry.total_records} records).`, 'success');
            await render();
          } catch (err) {
            showToast(getUserFriendlyErrorMessage(err), 'error');
          }
        }
      }
    });

    const header = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'Backup & Restore' }),
        el('p', {
          className: 'section-subtitle',
          text: 'Offline IndexedDB backups with automatic month-end scheduling, password protection, and safe atomic restore.'
        })
      ]),
      el('div', { className: 'table-actions' }, [backupNowBtn])
    ]);

    const statusCards = el('div', { className: 'card-grid' }, [
      el('section', { className: 'card' }, [
        el('h3', { className: 'card-title', text: 'Automatic Backup Status' }),
        el('p', { className: 'card-value', text: 'Active (Month-End)' }),
        el('p', {
          className: 'card-meta',
          text: 'Jan: Full (Prev Yr + Jan) · Mar/Jun/Sep: Full YTD · Other months: Incremental · Missed runs auto-catch on launch.'
        })
      ]),
      el('section', { className: 'card' }, [
        el('h3', { className: 'card-title', text: 'Last Successful Backup' }),
        el('p', {
          className: 'card-value',
          text: lastBackup ? formatDisplayDate(lastBackup.scheduled_backup_date) : 'None yet'
        }),
        el('p', {
          className: 'card-meta',
          text: lastBackup
            ? `${formatBackupTypeLabel(lastBackup.backup_type)} · ${lastBackup.total_records} records (${formatBytes(lastBackup.size_bytes)})`
            : 'Click "Backup Now" to create your first full backup.'
        })
      ]),
      el('section', { className: 'card' }, [
        el('h3', { className: 'card-title', text: 'Next Scheduled Backup' }),
        el('p', { className: 'card-value', text: formatDisplayDate(nextSchedule.scheduledDate) }),
        el('p', { className: 'card-meta', text: nextSchedule.label })
      ]),
      el('section', { className: 'card' }, [
        el('h3', { className: 'card-title', text: 'Backup Password' }),
        el('p', {
          className: 'card-value',
          text: passwordStatus.enabled ? 'Protected (PBKDF2)' : 'Not Set'
        }),
        el('p', {
          className: 'card-meta',
          text: passwordStatus.enabled
            ? 'Required before creating protected manual backups, downloading archived protected backups, or restoring.'
            : 'Set a backup password below to gate sensitive backup/restore actions.'
        })
      ])
    ]);

    const telegramBox = el('div', { className: 'alert-box alert-box--info' }, [
      el('div', {}, [
        el('strong', { text: 'Manual Private Telegram Backup Workflow & Security Note: ' }),
        el('span', {
          text: 'No Telegram bot tokens or cloud sync are used. After downloading any `.ntbak.json` backup file, manually upload it to your private Telegram Saved Messages or private backup channel. Note: backup files store business records in readable JSON verified by SHA-256 checksum (contents are not encrypted); password configuration protects access via salted PBKDF2-SHA256 verification without storing plaintext passwords.'
        })
      ])
    ]);

    // Password Settings Form
    const curPwIn = el('input', {
      className: 'input',
      attrs: { type: 'password', placeholder: 'Current backup password', autocomplete: 'current-password' }
    });
    const newPwIn = el('input', {
      className: 'input',
      attrs: { type: 'password', required: true, minlength: '4', placeholder: 'Min 4 characters', autocomplete: 'new-password' }
    });
    const confirmPwIn = el('input', {
      className: 'input',
      attrs: { type: 'password', required: true, minlength: '4', placeholder: 'Confirm new password', autocomplete: 'new-password' }
    });

    const passwordSection = el('section', { className: 'card', attrs: { style: 'margin-bottom: 20px;' } }, [
      el('h3', { className: 'section-title', text: 'Password Settings', attrs: { style: 'font-size: 1.05rem; margin-bottom: 8px;' } }),
      el(
        'form',
        {
          on: {
            submit: async (e) => {
              e.preventDefault();
              if (newPwIn.value !== confirmPwIn.value) {
                showToast('New password and confirmation do not match.', 'error');
                return;
              }
              try {
                await backupService.setBackupPassword(newPwIn.value, curPwIn.value);
                showToast('Backup password updated cleanly.', 'success');
                await render();
              } catch (err) {
                showToast(getUserFriendlyErrorMessage(err), 'error');
              }
            }
          }
        },
        [
          el('div', { className: 'form-grid' }, [
            passwordStatus.enabled
              ? el('div', { className: 'form-field' }, [
                  el('label', { className: 'form-label', text: 'Current Password *' }),
                  curPwIn
                ])
              : null,
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: passwordStatus.enabled ? 'New Password *' : 'Set Backup Password *' }),
              newPwIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Confirm Password *' }),
              confirmPwIn
            ])
          ].filter(Boolean)),
          el('div', { className: 'form-actions' }, [
            el('button', {
              className: 'btn btn-primary',
              text: passwordStatus.enabled ? 'Change Password' : 'Enable Password Protection',
              attrs: { type: 'submit' }
            }),
            passwordStatus.enabled
              ? el('button', {
                  className: 'btn btn-danger',
                  text: 'Remove Password',
                  attrs: { type: 'button' },
                  on: {
                    click: async () => {
                      const pw = await promptPasswordModal({
                        title: 'Remove Backup Password',
                        description: 'Enter your current backup password to disable password protection.',
                        confirmLabel: 'Remove Password'
                      });
                      if (pw === null) return;
                      try {
                        await backupService.removeBackupPassword(pw);
                        showToast('Backup password removed.', 'info');
                        await render();
                      } catch (err) {
                        showToast(getUserFriendlyErrorMessage(err), 'error');
                      }
                    }
                  }
                })
              : null
          ].filter(Boolean))
        ]
      )
    ]);

    // Restore Backup Section
    const fileIn = el('input', {
      className: 'input',
      attrs: {
        id: 'restore-file-input',
        type: 'file',
        accept: '.json,.ntbak.json,.txt,application/json,text/plain'
      }
    });
    const restorePwIn = el('input', {
      className: 'input',
      attrs: {
        id: 'restore-password-input',
        type: 'password',
        placeholder: 'Required if backup or device is password protected'
      }
    });
    const safetyCheck = el('input', {
      attrs: { id: 'restore-safety-check', type: 'checkbox', checked: true }
    });
    const restoreFeedbackBox = el('div', {
      className: 'alert-box',
      attrs: { id: 'restore-feedback-box', style: 'display: none; margin-top: 12px;' }
    });
    const restoreSubmitBtn = el('button', {
      className: 'btn btn-danger',
      text: 'Validate & Restore Backup',
      attrs: { type: 'submit' }
    });

    function showRestoreFeedback(kind, message) {
      restoreFeedbackBox.className = `alert-box alert-box--${kind}`;
      restoreFeedbackBox.textContent = message;
      restoreFeedbackBox.style.display = 'block';
    }

    const restoreSection = el('section', { className: 'card', attrs: { style: 'margin-bottom: 20px;' } }, [
      el('h3', { className: 'section-title', text: 'Restore Backup', attrs: { style: 'font-size: 1.05rem; margin-bottom: 8px;' } }),
      el('p', {
        className: 'form-help',
        text: 'Select a valid `.ntbak.json` backup file. Integrity, schema version, and password are verified before touching IndexedDB.',
        attrs: { style: 'margin-bottom: 12px;' }
      }),
      el(
        'form',
        {
          on: {
            submit: async (e) => {
              e.preventDefault();
              restoreFeedbackBox.style.display = 'none';
              const file = fileIn.files?.[0];
              if (!file) {
                const msg = 'Please select a backup `.ntbak.json` file to restore.';
                showRestoreFeedback('warning', msg);
                showToast(msg, 'error');
                return;
              }
              try {
                restoreSubmitBtn.disabled = true;
                restoreSubmitBtn.textContent = 'Validating & Restoring…';
                const rawText = await file.text();

                let passwordToUse = restorePwIn.value;
                let validated;
                try {
                  validated = await backupService.validateBackupFile(rawText, {
                    password: passwordToUse
                  });
                } catch (valErr) {
                  const needsPw =
                    !passwordToUse &&
                    /password/i.test(String(valErr?.message || ''));
                  if (!needsPw) {
                    throw valErr;
                  }
                  const prompted = await promptPasswordModal({
                    title: 'Enter Backup Password for Restore',
                    description:
                      'This backup or device is password-protected. Enter the password to validate and restore.',
                    confirmLabel: 'Verify Password'
                  });
                  if (prompted === null) {
                    return;
                  }
                  passwordToUse = prompted;
                  restorePwIn.value = prompted;
                  validated = await backupService.validateBackupFile(rawText, {
                    password: passwordToUse
                  });
                }

                const pkg = validated.package;
                const ok = await confirmAction({
                  title: `Restore ${formatBackupTypeLabel(pkg.backup_type)}?`,
                  message: validated.isIncremental
                    ? `Apply incremental backup dated ${formatDisplayDate(pkg.scheduled_backup_date)} (${validated.totalRecords} updated records)?`
                    : `Replace local business data with backup dated ${formatDisplayDate(pkg.scheduled_backup_date)} (${validated.totalRecords} records)?`,
                  confirmLabel: 'Confirm & Restore',
                  danger: !validated.isIncremental
                });
                if (!ok) return;

                const res = await backupService.restoreBackup(rawText, {
                  password: passwordToUse,
                  createSafetyBackup: safetyCheck.checked
                });
                if (res.safetyBackup) {
                  triggerBlobDownload(res.safetyBackup.blob, res.safetyBackup.filename);
                }
                const successMsg = `Restore completed cleanly (${res.restoredRecordsCount} records restored).`;
                showToast(successMsg, 'success', 6000);
                await render();
                const postBox = container.querySelector('#restore-feedback-box');
                if (postBox) {
                  postBox.className = 'alert-box alert-box--info';
                  postBox.textContent = successMsg;
                  postBox.style.display = 'block';
                }
              } catch (err) {
                const errMsg = getUserFriendlyErrorMessage(err);
                showRestoreFeedback('danger', `Restore blocked safely (existing data preserved): ${errMsg}`);
                showToast(errMsg, 'error');
              } finally {
                restoreSubmitBtn.disabled = false;
                restoreSubmitBtn.textContent = 'Validate & Restore Backup';
              }
            }
          }
        },
        [
          el('div', { className: 'form-grid' }, [
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Select Backup File *', attrs: { for: 'restore-file-input' } }),
              fileIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Backup Password', attrs: { for: 'restore-password-input' } }),
              restorePwIn
            ]),
            el('div', { className: 'form-field form-field--full' }, [
              el('label', { className: 'checkbox-row', attrs: { for: 'restore-safety-check' } }, [
                safetyCheck,
                el('span', { text: 'Create & download a safety backup before replacing local data (Recommended)' })
              ])
            ])
          ]),
          restoreFeedbackBox,
          el('div', { className: 'form-actions' }, [restoreSubmitBtn])
        ]
      )
    ]);

    // Backup History Table
    const historyWrap = el('div', { className: 'table-wrap' });
    if (history.length === 0) {
      historyWrap.appendChild(
        el('div', { className: 'empty-state' }, [
          el('p', { text: 'No backups recorded yet. Automatic month-end backups and manual backups appear here and are never deleted automatically.' })
        ])
      );
    } else {
      historyWrap.appendChild(
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Backup Date' }),
              el('th', { text: 'Type & Trigger' }),
              el('th', { text: 'Filename' }),
              el('th', { text: 'Records / Size' }),
              el('th', { text: 'Telegram Upload' }),
              el('th', { text: 'Actions' })
            ])
          ]),
          el(
            'tbody',
            {},
            history.map((h) =>
              el('tr', {}, [
                el('td', { text: formatDisplayDate(h.scheduled_backup_date) }),
                el('td', {}, [
                  el('strong', { text: formatBackupTypeLabel(h.backup_type) }),
                  el('div', { className: 'form-help', text: h.trigger })
                ]),
                el('td', { text: h.filename }),
                el('td', { text: `${h.total_records || 0} records · ${formatBytes(h.size_bytes || 0)}` }),
                el('td', {}, [
                  h.manual_upload_confirmed_at
                    ? el('span', { className: 'status-pill status-pill--success', text: 'Uploaded' })
                    : el('span', { className: 'status-pill status-pill--warning', text: 'Pending Manual Upload' })
                ]),
                el('td', {}, [
                  el('div', { className: 'table-actions' }, [
                    el('button', {
                      className: 'btn btn-primary btn-sm',
                      text: 'Download',
                      attrs: { type: 'button' },
                      on: {
                        click: async () => {
                          let pw = '';
                          if (h.password_protected && passwordStatus.enabled) {
                            pw = await promptPasswordModal({
                              title: 'Download Protected Backup',
                              description: `Enter your backup password to download ${h.filename}.`,
                              confirmLabel: 'Download'
                            });
                            if (pw === null) return;
                          }
                          try {
                            await backupService.downloadArchivedBackup(h.id, { password: pw });
                            showToast(`Downloaded ${h.filename}.`, 'success');
                          } catch (err) {
                            showToast(getUserFriendlyErrorMessage(err), 'error');
                          }
                        }
                      }
                    }),
                    !h.manual_upload_confirmed_at
                      ? el('button', {
                          className: 'btn btn-sm',
                          text: 'Mark Telegram Uploaded',
                          attrs: { type: 'button' },
                          on: {
                            click: async () => {
                              await backupService.markTelegramUploaded(h.id);
                              showToast('Marked as manually uploaded to private Telegram channel.', 'success');
                              await render();
                            }
                          }
                        })
                      : null
                  ].filter(Boolean))
                ])
              ])
            )
          )
        ])
      );
    }

    container.append(
      header,
      statusCards,
      telegramBox,
      passwordSection,
      restoreSection,
      el('h3', { className: 'section-title', text: 'Backup History (Retained Permanently)', attrs: { style: 'font-size: 1.1rem; margin: 8px 0 10px;' } }),
      historyWrap
    );
  }

  await render();
}
