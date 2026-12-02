import { apiFetch } from "./api.js";
import { Auth } from "./auth.js";
import { Toast } from "./components/Toast.js";
import { Pagination } from "./components/Pagination.js";
import { escapeHtml, sanitizeUrl } from "./utils/sanitize.js";

let isSlugView = false;

function formatPrintDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    const month = d.toLocaleString('en-GB', { month: 'short' });
    const year = d.getFullYear().toString().slice(-2);
    return `${month} ${year}`;
}

document.addEventListener('DOMContentLoaded', async () => {
    const app = document.getElementById('app-root');
    let quill = null;
    let currentDoc = null;
    let canManage = false;

    // Check permissions
    try {
        const status = await Auth.checkStatus();
        canManage = status.logged_in && status.permissions && status.permissions.includes('manage_settings');
    } catch (e) {
        canManage = false;
    }

    function renderList() {
        document.getElementById('header-title').textContent = 'Squadron Documents';
        app.innerHTML = `
            <div class="flex-row justify-between align-center mb-lg">
                <h2>Documents</h2>
                ${canManage ? `<button id="btn-new-doc" class="btn btn-primary"><span class="material-symbols-outlined">add</span> New Document</button>` : ''}
            </div>
            <div id="doc-list" class="flex-col gap-sm">Loading...</div>
        `;

        if (document.getElementById('btn-new-doc')) {
            document.getElementById('btn-new-doc').onclick = () => renderEditor();
        }

        apiFetch('api/documents.php').then(docs => {
            const list = document.getElementById('doc-list');
            if (docs.length === 0) {
                list.innerHTML = '<p class="text-muted">No documents found.</p>';
                return;
            }
            list.innerHTML = '';
            docs.forEach(doc => {
                const div = document.createElement('div');
                div.className = 'doc-list-item flex-row justify-between align-center';
                div.style.cursor = 'pointer';
                
                let controlsHtml = '';
                const canEditDoc = canManage || doc.can_edit;
                if (canEditDoc) {
                    controlsHtml = `
                        <div class="flex-row gap-xs no-print" style="margin-left:auto; margin-right:1rem;">
                            <button class="btn btn-secondary btn-edit-inline" style="padding: 0.25rem 0.5rem;"><span class="material-symbols-outlined" style="font-size:1rem;">edit</span></button>
                            ${canManage ? `<button class="btn btn-secondary btn-del-inline text-error" style="padding: 0.25rem 0.5rem;"><span class="material-symbols-outlined" style="font-size:1rem;">delete</span></button>` : ''}
                        </div>
                    `;
                }

                div.innerHTML = `
                    <div style="flex:1;">
                        <div style="font-size:1.2rem; font-weight:bold; color:var(--raf-deep-blue);">${escapeHtml(doc.title)}</div>
                        <div class="doc-meta mt-xs">Issue ${escapeHtml(doc.issue_number)} | ${escapeHtml(doc.issue_date)}</div>
                    </div>
                    ${controlsHtml}
                    <span class="material-symbols-outlined text-muted" style="pointer-events:none;">chevron_right</span>
                `;

                div.onclick = () => {
                    window.history.pushState({}, '', `index.php?page=documents&d=${doc.slug}`);
                    renderView(doc.slug, true);
                };
                
                if (canEditDoc) {
                    div.querySelector('.btn-edit-inline').onclick = (e) => {
                        e.stopPropagation();
                        // Fetch full doc to edit
                        apiFetch(`api/documents.php?id=${doc.id}`).then(fullDoc => renderEditor(fullDoc));
                    };
                    if (canManage) {
                        div.querySelector('.btn-del-inline').onclick = (e) => {
                            e.stopPropagation();
                            if (confirm('Are you sure you want to delete this document?')) {
                                apiFetch('api/documents.php', 'DELETE', {id: doc.id}).then(() => {
                                    Toast.show('Deleted', 'success');
                                    renderList();
                                });
                            }
                        };
                    }
                }

                list.appendChild(div);
            });
        }).catch(e => {
            document.getElementById('doc-list').innerHTML = `<p class="text-error">Error loading documents.</p>`;
        });
    }

    function renderView(id, isSlug = false) {
        const queryParam = isSlug ? 'slug' : 'id';
        apiFetch(`api/documents.php?${queryParam}=${id}`).then(doc => {
            currentDoc = doc;
            document.getElementById('header-title').textContent = doc.title;
            let historyHtml = '';
            if (doc.history && doc.history.length > 0) {
                historyHtml = `
                    <details class="doc-amendments-section">
                        <summary style="cursor:pointer; font-size:1.2rem; font-weight:bold; color:var(--raf-deep-blue); margin-bottom: 1rem;">Record of Amendments</summary>
                        <table class="doc-history-table">
                            <thead>
                                <tr>
                                    <th style="width:10%;">Issue No.</th>
                                    <th style="width:15%;">Date</th>
                                    <th>Summary of Changes</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${doc.history.map(h => `
                                    <tr>
                                        <td>${escapeHtml(h.issue_number)}</td>
                                        <td>${escapeHtml(h.issue_date)}</td>
                                        <td>${escapeHtml(h.summary)}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </details>
                `;
            }

            app.innerHTML = `
                <div class="no-print mb-md flex-row justify-between align-center">
                    <button class="btn btn-secondary" id="btn-back-to-list"><span class="material-symbols-outlined">arrow_back</span> Back</button>
                    <div class="flex-row gap-sm">
                        <button class="btn btn-secondary" id="btn-print-doc"><span class="material-symbols-outlined">print</span> Print</button>
                        ${(canManage || doc.can_edit) ? `<button id="btn-edit-doc" class="btn btn-primary"><span class="material-symbols-outlined">edit</span> Edit</button>` : ''}
                    </div>
                </div>
                <div class="doc-view">
                    <div class="doc-meta mb-lg no-print" style="border-bottom: 2px solid var(--raf-deep-blue); padding-bottom: 0.5rem;">Issue ${escapeHtml(doc.issue_number)} | ${escapeHtml(doc.issue_date)}</div>
                    <div class="ql-editor" style="padding:0;">${doc.content}</div>
                    ${historyHtml}
                </div>
                <div class="print-only-footer">Issue ${escapeHtml(doc.issue_number)} | ${escapeHtml(formatPrintDate(doc.issue_date))}</div>
            `;

            document.getElementById('btn-back-to-list').onclick = () => {
                window.history.pushState({}, '', 'index.php?page=documents');
                renderList();
            };

            document.getElementById('btn-print-doc').onclick = () => {
                window.print();
            };

            if (document.getElementById('btn-edit-doc')) {
                document.getElementById('btn-edit-doc').onclick = () => renderEditor(doc);
            }
        });
    }

    function renderEditor(doc = null) {
        currentDoc = doc || { title: '', content: '', issue_number: '1.0', history: [], access_roles: '{}' };

        let accessRoles = {};
        try {
            accessRoles = typeof currentDoc.access_roles === 'string' ? JSON.parse(currentDoc.access_roles) : (currentDoc.access_roles || {});
        } catch (e) { accessRoles = {}; }

        app.innerHTML = `
            <div class="mb-md flex-row justify-between align-center">
                <button class="btn btn-secondary" id="btn-cancel-edit">Cancel</button>
                <div class="flex-row gap-sm align-center">
                    ${canManage ? `<button class="btn btn-secondary flex-center gap-xs" id="btn-doc-access" style="padding: 0.5rem 1rem;"><span class="material-symbols-outlined" style="font-size: 1.25rem;">security</span> Access</button>` : ''}
                    <button class="btn btn-primary flex-center gap-xs" id="btn-save-doc" style="padding: 0.5rem 1rem;"><span class="material-symbols-outlined" style="font-size: 1.25rem;">save</span> Save</button>
                </div>
            </div>

            <input type="text" id="doc-title" class="form-control mb-md" style="font-size:1.5rem; font-weight:bold;" placeholder="Document Title" value="${escapeHtml(currentDoc.title)}">

            <div class="flex-row align-center mb-md" style="font-size: 1.2rem;">
                <span class="text-muted" style="margin-right: 4px;">index.php?page=documents&amp;d=</span>
                <input type="text" id="doc-slug" class="form-control" style="flex:1; font-family:monospace;" placeholder="auto-generated-slug" value="${escapeHtml(currentDoc.slug || '')}">
            </div>

            <div class="mb-md flex-row justify-between align-center">
                <span class="text-muted">Current Issue: <strong>${escapeHtml(currentDoc.issue_number)}</strong></span>
            </div>

            <div id="editor-container"></div>
        `;

        const galleryModal = document.getElementById('gallery-modal');
        let currentRange = null;

        const selectDocGalleryImage = (url) => {
            if (currentRange && quill) {
                quill.insertEmbed(currentRange.index, 'image', url);
            }
            if (galleryModal) galleryModal.classList.add('hidden');
        };

        const loadGallery = async (page) => {
            try {
                const data = await apiFetch(`api/images.php?action=list&page=${page}`);
                const grid = document.getElementById('gallery-grid');
                grid.innerHTML = data.images.map(img => `
                    <div class="gallery-item" style="position:relative; cursor:pointer;" data-url="${escapeHtml(sanitizeUrl(img.url))}">
                        <img src="${escapeHtml(sanitizeUrl(img.thumb_url || img.url))}" alt="${escapeHtml(img.title || '')}" style="width:100%; height:7.5rem; object-fit:cover; border-radius:0.25rem; box-shadow:0 0.125rem 0.25rem rgba(0,0,0,0.2);">
                    </div>
                `).join('');

                // Attach event listeners for gallery items
                grid.querySelectorAll('.gallery-item').forEach((item, idx) => {
                    item.addEventListener('click', () => {
                        const img = data.images[idx];
                        if (img && window.ImageEditor) {
                            window.ImageEditor.edit(img, {
                                buttonText: 'Accept Image',
                                onAccept: (updatedImg) => {
                                    selectDocGalleryImage(updatedImg.url);
                                }
                            });
                        } else {
                            selectDocGalleryImage(img.url);
                        }
                    });
                });

                if (typeof Pagination !== 'undefined') {
                    const pag = new Pagination('gallery-pagination', loadGallery);
                    pag.render(data.page, data.pages);
                }
            } catch(e) {
                console.error("Gallery load error", e);
            }
        };

        const imageHandler = () => {
            if (quill) {
                currentRange = quill.getSelection(true);
                if (galleryModal) {
                    galleryModal.classList.remove('hidden');
                    loadGallery(1);
                }
            }
        };

        if (document.getElementById('btn-close-gallery')) {
            document.getElementById('btn-close-gallery').onclick = () => {
                if (galleryModal) galleryModal.classList.add('hidden');
            };
        }

        if (document.getElementById('btn-upload-new')) {
            document.getElementById('btn-upload-new').onclick = () => {
                if (window.ImageEditor) {
                    window.ImageEditor.openNew({
                        buttonText: 'Accept Image',
                        onAccept: (updatedImg) => {
                            selectDocGalleryImage(updatedImg.url);
                            loadGallery(1);
                        }
                    });
                }
            };
        }

        quill = new Quill('#editor-container', {
            theme: 'snow',
            modules: {
                toolbar: {
                    container: [
                        [{ 'header': [1, 2, 3, false] }],
                        ['bold', 'italic', 'underline'],
                        [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                        ['link', 'image'],
                        ['clean']
                    ],
                    handlers: {
                        image: imageHandler
                    }
                }
            }
        });

        if (currentDoc.content) {
            quill.root.innerHTML = currentDoc.content;
        }

        const titleInput = document.getElementById('doc-title');
        const slugInput = document.getElementById('doc-slug');
        let slugManuallyEdited = !!currentDoc.slug;
        slugInput.addEventListener('input', () => { slugManuallyEdited = true; });
        titleInput.addEventListener('input', () => {
            if (!slugManuallyEdited) {
                slugInput.value = titleInput.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
            }
        });

        document.getElementById('btn-cancel-edit').onclick = () => {
            if (currentDoc.id) {
                window.history.pushState({}, '', `index.php?page=documents&d=${currentDoc.slug}`);
                renderView(currentDoc.slug, true);
            }
            else {
                window.history.pushState({}, '', 'index.php?page=documents');
                renderList();
            }
        };

        if (canManage) {
            document.getElementById('btn-doc-access').onclick = async () => {
                let roles = [];
                try {
                    const res = await apiFetch('api/roles.php?action=basic_list');
                    roles = res.roles || [];
                } catch (e) {
                    console.error("Failed to fetch roles", e);
                    return;
                }

                const guestAccess = accessRoles['guest'] || 'view';

                let rolesHtml = `
                    <div class="role-access-radios mb-sm" data-role="guest" data-rolename="guest" style="display: grid; grid-template-columns: 1fr 90px 80px 80px; align-items: center; gap: 0.5rem; border-bottom: 1px solid #eee; padding-bottom: 0.5rem;">
                        <strong>Guest (Not logged in)</strong>
                        <label style="cursor: pointer; margin: 0;"><input type="radio" name="access_guest" value="hidden" ${guestAccess === 'hidden' ? 'checked' : ''}> Hidden</label>
                        <label style="cursor: pointer; margin: 0;"><input type="radio" name="access_guest" value="view" ${guestAccess === 'view' ? 'checked' : ''}> View</label>
                        <span></span>
                    </div>
                `;

                roles.forEach(r => {
                    const roleNameLower = r.name.toLowerCase();
                    const defaultAccess = (roleNameLower === 'admin' || roleNameLower === 'staff') ? 'edit' : 'view';
                    const rAccess = accessRoles[r.id] || defaultAccess;
                    
                    rolesHtml += `
                        <div class="role-access-radios mb-sm" data-role="${escapeHtml(r.id)}" data-rolename="${escapeHtml(r.name)}" style="display: grid; grid-template-columns: 1fr 90px 80px 80px; align-items: center; gap: 0.5rem; border-bottom: 1px solid #eee; padding-bottom: 0.5rem;">
                            <strong>${escapeHtml(r.name)}</strong>
                            <label style="cursor: pointer; margin: 0;"><input type="radio" name="access_${escapeHtml(r.id)}" value="hidden" ${rAccess === 'hidden' ? 'checked' : ''}> Hidden</label>
                            <label style="cursor: pointer; margin: 0;"><input type="radio" name="access_${escapeHtml(r.id)}" value="view" ${rAccess === 'view' ? 'checked' : ''}> View</label>
                            <label style="cursor: pointer; margin: 0;"><input type="radio" name="access_${escapeHtml(r.id)}" value="edit" ${rAccess === 'edit' ? 'checked' : ''}> Edit</label>
                        </div>
                    `;
                });

                const accessModalHtml = `
                    <dialog id="access-modal" style="padding:0; border:none; border-radius:var(--space-md); max-width:600px; width:100%; box-shadow: 0 10px 25px rgba(0,0,0,0.2); margin: auto !important;">
                        <div style="padding: 2rem; background:white;">
                            <h2 style="margin-top:0; color:var(--raf-deep-blue); font-size: 1.8rem; border-bottom: 2px solid var(--colour-primary); padding-bottom: 0.5rem; margin-bottom: 1.5rem;">Access Permissions</h2>
                            <p class="text-muted mb-md">Set who can view or edit this document.</p>

                            <div class="flex-col gap-xs mb-lg" style="max-height: 40vh; overflow-y: auto;">
                                ${rolesHtml}
                            </div>

                            <div class="flex-row justify-end gap-md">
                                <button class="btn btn-primary" id="btn-access-done" style="padding: 0.5rem 1.5rem;">Done</button>
                            </div>
                        </div>
                    </dialog>
                `;

                document.body.insertAdjacentHTML('beforeend', accessModalHtml);
                const modal = document.getElementById('access-modal');
                modal.addEventListener('close', () => {
                    document.body.style.overflow = '';
                    modal.remove();
                }, { once: true });
                modal.showModal();
                document.body.style.overflow = 'hidden';

                document.getElementById('btn-access-done').onclick = () => {
                    const radioGroups = modal.querySelectorAll('.role-access-radios');
                    radioGroups.forEach(group => {
                        const roleId = group.dataset.role;
                        const roleName = group.dataset.rolename.toLowerCase();
                        
                        const checkedRadio = group.querySelector('input[type="radio"]:checked');
                        if (checkedRadio) {
                            const val = checkedRadio.value;
                            const defaultAccess = (roleName === 'admin' || roleName === 'staff') ? 'edit' : 'view';

                            if (val === defaultAccess) {
                                delete accessRoles[roleId];
                            } else {
                                accessRoles[roleId] = val;
                            }
                        }
                    });

                    modal.close();
                };
            };
        }

        document.getElementById('btn-save-doc').onclick = () => {
            const title = titleInput.value;
            if (!title) { Toast.show('Title is required', 'error'); return; }

            const popupHtml = `
                <dialog id="version-modal" style="padding:0; border:none; border-radius:var(--space-md); max-width:550px; width:100%; box-shadow: 0 10px 25px rgba(0,0,0,0.2); margin: auto !important;">
                    <div style="padding: 2rem; background:white;">
                        <h2 style="margin-top:0; color:var(--raf-deep-blue); font-size: 2rem; border-bottom: 2px solid var(--colour-primary); padding-bottom: 0.5rem; margin-bottom: 1rem;">Save Document</h2>
                        <p class="mb-lg" style="font-size: 1.1rem;">Current Version: <strong>${escapeHtml(currentDoc.issue_number)}</strong></p>
                        
                        <div class="flex-col gap-sm" style="margin-bottom: 1.5rem;">
                            <label style="display:flex; align-items:center; padding: 0.75rem; background:#f9f9f9; border:1px solid #ddd; border-radius:var(--space-sm); cursor:pointer;">
                                <input type="radio" name="version_type" value="none" checked style="margin-right: 1rem; transform: scale(1.2);"> 
                                <div><strong style="font-size: 1.1rem;">None / Minor Correction</strong><br><span class="text-muted text-sm">No version bump</span></div>
                            </label>
                            <label style="display:flex; align-items:center; padding: 0.75rem; background:#f9f9f9; border:1px solid #ddd; border-radius:var(--space-sm); cursor:pointer;">
                                <input type="radio" name="version_type" value="point" style="margin-right: 1rem; transform: scale(1.2);"> 
                                <div><strong style="font-size: 1.1rem;">Point Release</strong><br><span class="text-muted text-sm">Typo fixes, minor clarifications (e.g. 1.0 &rarr; 1.1)</span></div>
                            </label>
                            <label style="display:flex; align-items:center; padding: 0.75rem; background:#f9f9f9; border:1px solid #ddd; border-radius:var(--space-sm); cursor:pointer;">
                                <input type="radio" name="version_type" value="major" style="margin-right: 1rem; transform: scale(1.2);"> 
                                <div><strong style="font-size: 1.1rem;">Major Release</strong><br><span class="text-muted text-sm">Structural changes, new material (e.g. 1.1 &rarr; 2.0)</span></div>
                            </label>
                        </div>

                        <div id="summary-container" style="display:none; margin-bottom: 1.5rem;">
                            <label class="form-label font-bold mb-xs" style="color:var(--raf-deep-blue);">Amendment Summary</label>
                            <input type="text" id="modal-summary" class="form-control" placeholder="Briefly describe the changes" style="font-size: 1.1rem;">
                        </div>

                        <div class="flex-row justify-end gap-md">
                            <button class="btn btn-secondary" id="btn-modal-cancel" style="padding: 0.5rem 1.5rem;">Cancel</button>
                            <button class="btn btn-primary" id="btn-modal-save" style="padding: 0.5rem 1.5rem;">Confirm Save</button>
                        </div>
                    </div>
                </dialog>
            `;

            document.body.insertAdjacentHTML('beforeend', popupHtml);
            const modal = document.getElementById('version-modal');
            modal.addEventListener('close', () => {
                document.body.style.overflow = '';
                modal.remove();
            }, { once: true });
            modal.showModal();
            document.body.style.overflow = 'hidden';

            const radios = modal.querySelectorAll('input[name="version_type"]');
            const summaryContainer = document.getElementById('summary-container');
            const summaryInput = document.getElementById('modal-summary');

            radios.forEach(r => {
                r.addEventListener('change', () => {
                    if (r.value === 'none') {
                        summaryContainer.style.display = 'none';
                    } else {
                        summaryContainer.style.display = 'block';
                        summaryInput.focus();
                    }
                });
            });

            document.getElementById('btn-modal-cancel').onclick = () => {
                modal.close();
            };

            document.getElementById('btn-modal-save').onclick = () => {
                const versionType = modal.querySelector('input[name="version_type"]:checked').value;
                let newIssueNumber = currentDoc.issue_number;
                
                if (versionType !== 'none') {
                    if (!summaryInput.value.trim()) {
                        Toast.show('Summary is required for version changes', 'error');
                        summaryInput.focus();
                        return;
                    }
                    
                    let parts = currentDoc.issue_number.split('.').map(Number);
                    if (parts.length !== 2) parts = [1, 0];
                    if (versionType === 'point') {
                        newIssueNumber = `${parts[0]}.${parts[1] + 1}`;
                    } else if (versionType === 'major') {
                        newIssueNumber = `${parts[0] + 1}.0`;
                    }
                }

                const payload = {
                    title: title,
                    content: quill.root.innerHTML,
                    issue_number: newIssueNumber,
                    summary: summaryInput.value.trim(),
                    slug: slugInput.value,
                    access_roles: accessRoles
                };

                const method = currentDoc.id ? 'PUT' : 'POST';
                if (currentDoc.id) payload.id = currentDoc.id;

                apiFetch('api/documents.php', method, payload).then((res) => {
                    modal.close();
                    Toast.show('Saved', 'success');

                    const savedSlug = slugInput.value.trim() || res?.slug || currentDoc.slug;
                    window.history.pushState({}, '', `index.php?page=documents&d=${savedSlug}`);
                    renderView(savedSlug, true);
                });
            };
        };
    }

    const urlParams = new URLSearchParams(window.location.search);
    const initialDocSlug = urlParams.get('d');

    if (initialDocSlug) {
        renderView(initialDocSlug, true);
    } else {
        renderList();
    }

    // Handle browser back/forward buttons
    window.addEventListener('popstate', (e) => {
        const params = new URLSearchParams(window.location.search);
        const slug = params.get('d');
        if (slug) {
            renderView(slug, true);
        } else {
            renderList();
        }
    });
});
