import { clearElement, el } from '../utils/sanitize.js';
import { showToast } from '../components/toast.js';
import { confirmAction } from '../components/modal.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';
import { checkForAppUpdate } from '../services/pwa/swRegister.js';

export async function renderSettingsPage(container, context) {
  const { services } = context;
  const { businessProfileService, assetService } = services;
  const activeObjectUrls = [];
  let showPreview = false;

  const cleanupUrls = () => {
    while (activeObjectUrls.length > 0) {
      URL.revokeObjectURL(activeObjectUrls.pop());
    }
  };

  async function render() {
    cleanupUrls();
    clearElement(container);

    const [profile, ops] = await Promise.all([
      businessProfileService.getProfile(),
      businessProfileService.getOperationalSettings()
    ]);

    const completion = businessProfileService.getProfileCompletionStatus(profile);

    const [logoUrl, logoMeta, stampUrl, stampMeta] = await Promise.all([
      assetService.getAssetDataUrl(profile.logo_asset_id),
      assetService.getAssetMetadata(profile.logo_asset_id),
      assetService.getAssetDataUrl(profile.proprietor_stamp_signature_asset_id),
      assetService.getAssetMetadata(profile.proprietor_stamp_signature_asset_id)
    ]);

    if (logoUrl) activeObjectUrls.push(logoUrl);
    if (stampUrl) activeObjectUrls.push(stampUrl);

    const header = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'Business Profile & Settings' }),
        el('p', {
          className: 'section-subtitle',
          text: 'Saved locally in IndexedDB. New bills use the latest saved details; previously issued bills keep their immutable snapshots.'
        })
      ]),
      el('div', { className: 'table-actions' }, [
        el('span', {
          className: `status-pill ${completion.isComplete ? 'status-pill--success' : 'status-pill--warning'}`,
          text: `Profile: ${completion.completedCount}/${completion.totalCount} Complete`
        }),
        el('button', {
          className: 'btn',
          text: showPreview ? 'Hide Bill Preview' : 'Preview Bill Header & Footer',
          attrs: { type: 'button' },
          on: {
            click: () => {
              showPreview = !showPreview;
              render();
            }
          }
        })
      ])
    ]);

    const elements = [header];

    if (showPreview) {
      const previewCard = el('section', {
        className: 'card',
        attrs: { style: 'margin-bottom: 20px; border: 2px solid var(--border-strong);' }
      }, [
        el('div', { className: 'section-header' }, [
          el('h3', { className: 'section-title', text: 'Saved Business Profile Preview (For New Bills)', attrs: { style: 'font-size: 1rem;' } }),
          el('span', { className: 'status-pill status-pill--info', text: 'Preview' })
        ]),
        el('div', { attrs: { style: 'display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; border-bottom: 1px solid var(--border-subtle); padding-bottom: 12px; margin-bottom: 12px;' } }, [
          logoUrl
            ? el('img', {
                attrs: { src: logoUrl, alt: 'Business logo preview', style: 'max-width: 96px; max-height: 72px; object-fit: contain;' }
              })
            : el('div', {
                className: 'form-help',
                text: '[No Logo Uploaded]',
                attrs: { style: 'padding: 12px; border: 1px dashed var(--border-strong); border-radius: 6px;' }
              }),
          el('div', { attrs: { style: 'flex: 1; min-width: 220px;' } }, [
            el('div', {
              text: profile.business_name || '[Placeholder: Business Name]',
              attrs: { style: 'font-size: 1.15rem; font-weight: 700;' }
            }),
            el('div', {
              className: 'card-meta',
              text: profile.address || '[Placeholder: Business Address]'
            }),
            el('div', {
              className: 'card-meta',
              text: [
                profile.mobile_number ? `Mobile: ${profile.mobile_number}` : null,
                profile.contact_details ? `Contact: ${profile.contact_details}` : null,
                profile.gstin ? `GSTIN: ${profile.gstin}` : null
              ]
                .filter(Boolean)
                .join(' · ') || '[Placeholder: Mobile / Contact / GSTIN]'
            })
          ])
        ]),
        el('div', { className: 'form-grid' }, [
          el('div', {}, [
            el('strong', { text: 'Bank & Payment Details', attrs: { style: 'font-size: 0.85rem;' } }),
            el('div', { className: 'card-meta', text: profile.bank_name ? `Bank: ${profile.bank_name}` : 'Bank: [Not set]' }),
            el('div', { className: 'card-meta', text: profile.account_holder_name ? `A/C Holder: ${profile.account_holder_name}` : 'A/C Holder: [Not set]' }),
            el('div', { className: 'card-meta', text: profile.account_number ? `A/C No: ${profile.account_number}` : 'A/C No: [Not set]' }),
            el('div', { className: 'card-meta', text: profile.ifsc_code ? `IFSC: ${profile.ifsc_code}` : 'IFSC: [Not set]' }),
            el('div', { className: 'card-meta', text: profile.gpay_upi_number ? `GPay / UPI: ${profile.gpay_upi_number}` : 'GPay / UPI: [Not set]' }),
            profile.other_payment_details
              ? el('div', { className: 'card-meta', text: `Other: ${profile.other_payment_details}` })
              : null
          ]),
          el('div', { attrs: { style: 'text-align: right;' } }, [
            el('div', { text: `For ${profile.business_name || 'Nikhil Transports'}`, attrs: { style: 'font-size: 0.85rem; font-weight: 600; margin-bottom: 8px;' } }),
            stampUrl
              ? el('img', {
                  attrs: { src: stampUrl, alt: 'Proprietor stamp and signature preview', style: 'max-width: 160px; max-height: 80px; object-fit: contain;' }
                })
              : el('div', { className: 'form-help', text: '[No Stamp & Signature PNG uploaded]' }),
            el('div', { className: 'form-help', text: 'Proprietor' })
          ])
        ])
      ]);
      elements.push(previewCard);
    }

    // 1. Business Profile Form (all structured fields)
    const nameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-name',
        type: 'text',
        required: true,
        placeholder: '[Placeholder: e.g. Nikhil Transports]',
        value: profile.business_name || ''
      }
    });
    const mobileInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-mobile',
        type: 'tel',
        placeholder: '[Placeholder: Primary Mobile Number]',
        value: profile.mobile_number || ''
      }
    });
    const contactInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-contact',
        type: 'text',
        placeholder: '[Placeholder: Alt Phone / Email]',
        value: profile.contact_details || ''
      }
    });
    const gstinInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-gstin',
        type: 'text',
        maxlength: '15',
        placeholder: '[Optional Placeholder: 15-char GSTIN]',
        value: profile.gstin || ''
      }
    });
    const addressInput = el('textarea', {
      className: 'textarea',
      attrs: {
        id: 'bp-address',
        placeholder: '[Placeholder: Registered Business Address]'
      }
    });
    addressInput.value = profile.address || '';

    const bankNameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-bank-name',
        type: 'text',
        placeholder: '[Placeholder: Bank Name]',
        value: profile.bank_name || ''
      }
    });
    const accountHolderInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-acc-holder',
        type: 'text',
        placeholder: '[Placeholder: Account Holder Name]',
        value: profile.account_holder_name || ''
      }
    });
    const accountNumberInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-acc-number',
        type: 'text',
        placeholder: '[Placeholder: Bank Account Number]',
        value: profile.account_number || ''
      }
    });
    const ifscInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-ifsc',
        type: 'text',
        maxlength: '11',
        placeholder: '[Placeholder: 11-char IFSC Code]',
        value: profile.ifsc_code || ''
      }
    });
    const gpayInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-gpay',
        type: 'text',
        placeholder: '[Optional Placeholder: GPay / UPI Number or ID]',
        value: profile.gpay_upi_number || ''
      }
    });
    const otherPaymentInput = el('input', {
      className: 'input',
      attrs: {
        id: 'bp-other-payment',
        type: 'text',
        placeholder: '[Optional Placeholder: Other Payment Instructions]',
        value: profile.other_payment_details || ''
      }
    });

    const profileForm = el(
      'form',
      {
        className: 'card',
        attrs: { style: 'margin-bottom: 20px;' },
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              await businessProfileService.saveProfile({
                business_name: nameInput.value,
                mobile_number: mobileInput.value,
                contact_details: contactInput.value,
                address: addressInput.value,
                gstin: gstinInput.value,
                bank_name: bankNameInput.value,
                account_holder_name: accountHolderInput.value,
                account_number: accountNumberInput.value,
                ifsc_code: ifscInput.value,
                gpay_upi_number: gpayInput.value,
                other_payment_details: otherPaymentInput.value
              });
              showToast('Business profile saved locally.', 'success');
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('h3', {
          className: 'section-title',
          text: 'Business & Bank Information',
          attrs: { style: 'font-size: 1.05rem; margin-bottom: 14px;' }
        }),
        el('div', { className: 'form-grid' }, [
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Business Name *', attrs: { for: 'bp-name' } }),
            nameInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Mobile Number', attrs: { for: 'bp-mobile' } }),
            mobileInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Contact Details', attrs: { for: 'bp-contact' } }),
            contactInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'GSTIN (optional)', attrs: { for: 'bp-gstin' } }),
            gstinInput
          ]),
          el('div', { className: 'form-field form-field--full' }, [
            el('label', { className: 'form-label', text: 'Business Address', attrs: { for: 'bp-address' } }),
            addressInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Bank Name', attrs: { for: 'bp-bank-name' } }),
            bankNameInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Account Holder Name', attrs: { for: 'bp-acc-holder' } }),
            accountHolderInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Account Number', attrs: { for: 'bp-acc-number' } }),
            accountNumberInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'IFSC Code', attrs: { for: 'bp-ifsc' } }),
            ifscInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'GPay / UPI Number', attrs: { for: 'bp-gpay' } }),
            gpayInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Other Payment Details', attrs: { for: 'bp-other-payment' } }),
            otherPaymentInput
          ])
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Save Business Profile', attrs: { type: 'submit' } }),
          el('button', {
            className: 'btn',
            text: showPreview ? 'Hide Preview' : 'Preview',
            attrs: { type: 'button' },
            on: {
              click: () => {
                showPreview = !showPreview;
                render();
              }
            }
          })
        ])
      ]
    );

    // 2. Logo and Proprietor Stamp & Signature Assets
    function buildAssetCard({ title, helpText, imageUrl, meta, accept, onUpload, onRemove, inputId }) {
      const fileInput = el('input', {
        attrs: { id: inputId, type: 'file', accept, hidden: true },
        on: {
          change: async () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            try {
              const buffer = await file.arrayBuffer();
              await onUpload({
                fileName: file.name,
                mimeType: file.type,
                bytes: new Uint8Array(buffer)
              });
              showToast(`${title} saved locally and included in future backups.`, 'success');
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
              fileInput.value = '';
            }
          }
        }
      });

      const previewNode = imageUrl
        ? el('img', {
            className: 'asset-preview-img',
            attrs: { src: imageUrl, alt: `${title} preview` }
          })
        : el('span', { className: 'form-help', text: 'No image uploaded yet.' });

      const actions = [
        el('button', {
          className: 'btn btn-primary btn-sm',
          text: imageUrl ? 'Replace Image' : 'Upload Image',
          attrs: { type: 'button' },
          on: { click: () => fileInput.click() }
        })
      ];

      if (imageUrl) {
        actions.push(
          el('button', {
            className: 'btn btn-danger btn-sm',
            text: 'Remove',
            attrs: { type: 'button' },
            on: {
              click: async () => {
                const ok = await confirmAction({
                  title: `Remove ${title}?`,
                  message:
                    'New bills will not display this image. Previously issued bills and historical backups remain preserved.',
                  confirmLabel: 'Remove',
                  danger: true
                });
                if (!ok) return;
                try {
                  await onRemove();
                  showToast(`${title} removed.`, 'info');
                  await render();
                } catch (err) {
                  showToast(getUserFriendlyErrorMessage(err), 'error');
                }
              }
            }
          })
        );
      }

      return el('section', { className: 'card' }, [
        el('h3', { className: 'section-title', text: title, attrs: { style: 'font-size: 1rem; margin-bottom: 6px;' } }),
        el('p', { className: 'form-help', text: helpText, attrs: { style: 'margin: 0 0 12px;' } }),
        el('div', { className: 'asset-preview-box' }, [previewNode]),
        meta
          ? el('p', {
              className: 'card-meta',
              text: `${meta.file_name} (${Math.max(1, Math.round(meta.size_bytes / 1024))} KB) · SHA-256: ${meta.checksum_sha256.slice(0, 12)}…`
            })
          : null,
        fileInput,
        el('div', { className: 'form-actions' }, actions)
      ]);
    }

    const assetsGrid = el('div', { className: 'card-grid' }, [
      buildAssetCard({
        title: 'Company Logo',
        helpText: 'Preferred: black & white truck with "NIKHIL TRANSPORTS", transparent PNG background.',
        imageUrl: logoUrl,
        meta: logoMeta,
        accept: 'image/png,image/jpeg,image/webp',
        inputId: 'upload-logo-input',
        onUpload: (data) => businessProfileService.uploadLogo(data),
        onRemove: () => businessProfileService.removeLogo()
      }),
      buildAssetCard({
        title: 'Proprietor Stamp & Signature',
        helpText: 'Upload one combined transparent PNG containing both the proprietor stamp and signature.',
        imageUrl: stampUrl,
        meta: stampMeta,
        accept: 'image/png',
        inputId: 'upload-stamp-input',
        onUpload: (data) => businessProfileService.uploadStampSignature(data),
        onRemove: () => businessProfileService.removeStampSignature()
      })
    ]);

    // 3. Invoice Numbering, Print Defaults & App Update Check
    const prefixInput = el('input', {
      className: 'input',
      attrs: { id: 'inv-prefix', type: 'text', value: ops.invoiceSequence.prefix || '' }
    });
    const nextNumInput = el('input', {
      className: 'input',
      attrs: {
        id: 'inv-next',
        type: 'number',
        min: '1',
        step: '1',
        value: String(ops.invoiceSequence.nextNumber || 1)
      }
    });
    const padInput = el('input', {
      className: 'input',
      attrs: {
        id: 'inv-pad',
        type: 'number',
        min: '1',
        max: '8',
        step: '1',
        value: String(ops.invoiceSequence.padLength || 4)
      }
    });
    const stampDefaultCheckbox = el('input', {
      attrs: {
        id: 'print-stamp-default',
        type: 'checkbox',
        checked: Boolean(ops.printSettings.includeStampByDefault)
      }
    });

    const opsForm = el(
      'form',
      {
        className: 'card',
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              await businessProfileService.saveOperationalSettings({
                prefix: prefixInput.value,
                nextNumber: nextNumInput.value,
                padLength: padInput.value,
                includeStampByDefault: stampDefaultCheckbox.checked
              });
              showToast('Invoice numbering & print settings saved.', 'success');
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('h3', {
          className: 'section-title',
          text: 'Invoice Numbering, Print & App Updates',
          attrs: { style: 'font-size: 1.05rem; margin-bottom: 8px;' }
        }),
        el('div', { className: 'alert-box alert-box--warning' }, [
          el('strong', { text: 'Device-Local Continuous Sequence: ' }),
          el('span', {
            text: `This device (${String(ops.deviceId).slice(0, 12)}…) issues continuous invoice numbers (no yearly reset). If you issue bills from both Windows and Android, configure distinct prefixes (e.g. NT-PC- vs NT-MOB-) to prevent duplicates.`
          })
        ]),
        el('div', { className: 'form-grid' }, [
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Invoice Prefix', attrs: { for: 'inv-prefix' } }),
            prefixInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Next Sequence Number', attrs: { for: 'inv-next' } }),
            nextNumInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Zero-Padding Digits', attrs: { for: 'inv-pad' } }),
            padInput
          ]),
          el('div', { className: 'form-field' }, [
            el('span', { className: 'form-label', text: 'Bill Signature Default' }),
            el('label', { className: 'checkbox-row', attrs: { for: 'print-stamp-default' } }, [
              stampDefaultCheckbox,
              el('span', { text: 'Check "Add Proprietor Stamp & Signature" by default' })
            ])
          ])
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Save Invoice & Print Settings', attrs: { type: 'submit' } }),
          el('button', {
            className: 'btn',
            text: 'Check for App Update',
            attrs: { type: 'button' },
            on: {
              click: async () => {
                const res = await checkForAppUpdate();
                showToast(res.message, res.updated ? 'success' : 'info');
              }
            }
          })
        ])
      ]
    );

    elements.push(profileForm, assetsGrid, opsForm);
    container.append(...elements);
  }

  await render();
  return cleanupUrls;
}
