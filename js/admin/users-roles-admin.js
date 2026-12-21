// js/admin/users-roles-admin.js
import { apiFetch } from '../api.js';
import { Toast } from '../components/Toast.js';
import { escapeHtml } from '../utils/sanitize.js';
import { openModal, closeModal, bindModalBackdropClose } from '../utils/modal.js';
import { createRoleDeleteDialog, renderRolesMatrixTable } from '../utils/programme-settings-editor.js';

/**
 * Initializes the Users & Roles admin tab (user CRUD modals and permissions matrix).
 *
 * @param {{ getPermissions: () => Array<string> }} deps
 */
export function initUsersRolesAdmin({ getPermissions }) {
    let rolesData = [];

    const roleDeleteDialog = createRoleDeleteDialog({
        dialogEl: document.getElementById('role-delete-dialog')
    });

    async function loadUsers() {
        const data = await apiFetch('api/users.php?action=list');
        if (!data || !data.users) return;

        rolesData = data.roles || [];
        const tbody = document.getElementById('users-table-body');
        if (!tbody) return;
        tbody.innerHTML = '';

        data.users.forEach((user) => {
            const tr = document.createElement('tr');
            tr.style.borderBottom = '1px solid var(--color-border)';

            const statusOptions = ['pending', 'active', 'disabled'].map((s) =>
                `<option value="${s}" ${user.status === s ? 'selected' : ''}>${s.charAt(0).toUpperCase() + s.slice(1)}</option>`
            ).join('');

            const roleOptions = `<option value="">(No Role)</option>` + rolesData.map((r) =>
                `<option value="${escapeHtml(r.id)}" ${user.role_id == r.id ? 'selected' : ''}>${escapeHtml(r.name)}</option>`
            ).join('');

            tr.innerHTML = `
                <td class="p-sm">${escapeHtml(user.id)}</td>
                <td class="p-sm"><strong>${escapeHtml(user.username)}</strong></td>
                <td class="p-sm">${escapeHtml(user.display_name || '')}</td>
                <td class="p-sm">
                    <select class="form-control admin-select-status w-auto" data-id="${escapeHtml(user.id)}">
                        ${statusOptions}
                    </select>
                </td>
                <td class="p-sm">
                    <select class="form-control admin-select-role w-auto" data-id="${escapeHtml(user.id)}">
                        ${roleOptions}
                    </select>
                </td>
                <td class="p-sm">
                    <div class="flex-row gap-xs">
                        <button class="btn btn-secondary btn-change-user-pwd" data-id="${escapeHtml(user.id)}" data-username="${escapeHtml(user.username)}" title="Change Password">
                            <span class="material-symbols-outlined">key</span>
                        </button>
                        <button class="btn btn-primary btn-delete-user" data-id="${escapeHtml(user.id)}" title="Delete User">
                            <span class="material-symbols-outlined">delete</span>
                        </button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });

        document.querySelectorAll('.admin-select-status').forEach((sel) => {
            sel.addEventListener('change', async (e) => {
                const id = e.target.getAttribute('data-id');
                const status = e.target.value;
                try {
                    await apiFetch('api/users.php?action=update_status', 'POST', { user_id: id, status });
                    Toast.show('Status updated', 'success');
                } catch (err) {
                    Toast.show('Failed to update status', 'error');
                    loadUsers();
                }
            });
        });

        document.querySelectorAll('.admin-select-role').forEach((sel) => {
            sel.addEventListener('change', async (e) => {
                const id = e.target.getAttribute('data-id');
                const roleId = e.target.value;
                try {
                    await apiFetch('api/users.php?action=update_role', 'POST', { user_id: id, role_id: roleId });
                    Toast.show('Role updated', 'success');
                } catch (err) {
                    Toast.show('Failed to update role', 'error');
                    loadUsers();
                }
            });
        });

        document.querySelectorAll('.btn-change-user-pwd').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                const id = e.currentTarget.getAttribute('data-id');
                const username = e.currentTarget.getAttribute('data-username');
                document.getElementById('change-password-user-id').value = id;
                document.getElementById('change-password-username-display').textContent = `User: ${username}`;
                document.getElementById('admin-new-password').value = '';
                document.getElementById('admin-confirm-password').value = '';
                const pwdModal = document.getElementById('admin-change-password-modal');
                bindModalBackdropClose(pwdModal);
                openModal(pwdModal);
            });
        });

        document.querySelectorAll('.btn-delete-user').forEach((btn) => {
            btn.addEventListener('click', async (e) => {
                if (!confirm('Are you sure you want to delete this user?')) return;
                const id = e.currentTarget.getAttribute('data-id');
                try {
                    await apiFetch('api/users.php?action=delete_user', 'POST', { user_id: id });
                    Toast.show('User deleted', 'success');
                    loadUsers();
                } catch (err) {
                    Toast.show('Failed to delete user', 'error');
                }
            });
        });
    }

    async function refreshUserRolesIfPermitted() {
        if (getPermissions().includes('manage_users')) {
            await loadUsers();
        }
    }

    async function loadRolesMatrix() {
        if (!getPermissions().includes('manage_roles')) return;
        const rolesTab = document.getElementById('subtab-btn-roles');
        if (rolesTab) rolesTab.style.display = 'inline-block';

        try {
            const data = await apiFetch('api/roles.php?action=list');
            if (data.roles && data.permissions) {
                rolesData = data.roles;
                renderRolesMatrixTable({
                    thead: document.getElementById('roles-table-head'),
                    tbody: document.getElementById('roles-table-body'),
                    roles: data.roles,
                    permissions: data.permissions,
                    rolePermissions: data.role_permissions || {},
                    onCreateRole: async ({ name, permission_ids }) => {
                        try {
                            await apiFetch('api/roles.php?action=create', 'POST', { name, permission_ids });
                            Toast.show(`Role "${name}" added`, 'success');
                            await loadRolesMatrix();
                            await refreshUserRolesIfPermitted();
                        } catch (err) {
                            console.error('Failed to create role', err);
                        }
                    },
                    onRenameRole: async (role, newName) => {
                        try {
                            await apiFetch('api/roles.php?action=rename', 'POST', { role_id: role.id, name: newName });
                            Toast.show(`Renamed role to "${newName}"`, 'success');
                            await loadRolesMatrix();
                            await refreshUserRolesIfPermitted();
                        } catch (err) {
                            console.error('Failed to rename role', err);
                            await loadRolesMatrix();
                        }
                    },
                    onDeleteRole: async (role) => {
                        const confirmed = await roleDeleteDialog.confirmDeleteRole(role);
                        if (!confirmed) return;
                        try {
                            await apiFetch('api/roles.php?action=delete', 'POST', { role_id: role.id });
                            Toast.show(`Role "${role.name}" deleted`, 'success');
                            await loadRolesMatrix();
                            await refreshUserRolesIfPermitted();
                        } catch (err) {
                            console.error('Failed to delete role', err);
                        }
                    }
                });
            }
        } catch (e) {
            console.error('Error loading roles', e);
        }
    }

    const btnSaveRoles = document.getElementById('btn-save-roles');
    btnSaveRoles?.addEventListener('click', async () => {
        const originalText = btnSaveRoles.innerHTML;
        btnSaveRoles.innerHTML = '<span class="material-symbols-outlined loading-spinner">autorenew</span> Saving...';
        btnSaveRoles.disabled = true;

        try {
            const rolesMap = {};
            document.querySelectorAll('.role-perm-checkbox').forEach((cb) => {
                const rId = cb.getAttribute('data-role-id');
                const pId = parseInt(cb.getAttribute('data-perm-id'), 10);
                if (!rolesMap[rId]) rolesMap[rId] = [];
                if (cb.checked || cb.disabled) {
                    rolesMap[rId].push(pId);
                }
            });

            for (const [rId, pIds] of Object.entries(rolesMap)) {
                await apiFetch('api/roles.php?action=update', 'POST', { role_id: rId, permission_ids: [...new Set(pIds)] });
            }
            Toast.show('Roles updated successfully', 'success');
        } catch (e) {
            Toast.show('Failed to update roles', 'error');
        }

        btnSaveRoles.innerHTML = originalText;
        btnSaveRoles.disabled = false;
    });

    // Add User Modal
    const addUserModal = document.getElementById('add-user-modal');
    const addUserRoleSelect = document.getElementById('add-user-role');

    document.getElementById('btn-add-user')?.addEventListener('click', () => {
        addUserRoleSelect.innerHTML = `<option value="">(No Role)</option>` + rolesData.map((r) =>
            `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`
        ).join('');
        document.getElementById('add-user-username').value = '';
        document.getElementById('add-user-display').value = '';
        document.getElementById('add-user-password').value = '';
        bindModalBackdropClose(addUserModal);
        openModal(addUserModal);
    });

    document.getElementById('btn-close-add-user')?.addEventListener('click', () => closeModal(addUserModal));

    document.getElementById('add-user-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const result = await apiFetch('api/users.php?action=add_user', 'POST', {
                username: document.getElementById('add-user-username').value,
                display_name: document.getElementById('add-user-display').value,
                password: document.getElementById('add-user-password').value,
                role_id: addUserRoleSelect.value
            });
            if (result.success) {
                Toast.show('User added successfully', 'success');
                closeModal(addUserModal);
                loadUsers();
            } else {
                Toast.show(result.error || 'Failed to add user', 'error');
            }
        } catch (err) {
            Toast.show('An error occurred', 'error');
        }
    });

    // Admin Change User Password Modal
    const adminChangePasswordModal = document.getElementById('admin-change-password-modal');
    document.getElementById('btn-close-admin-change-password')?.addEventListener('click', () => closeModal(adminChangePasswordModal));

    document.getElementById('admin-change-password-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const user_id = document.getElementById('change-password-user-id').value;
        const new_password = document.getElementById('admin-new-password').value;
        const confirm_password = document.getElementById('admin-confirm-password').value;

        if (new_password !== confirm_password) {
            Toast.show('Passwords do not match', 'error');
            return;
        }

        try {
            const result = await apiFetch('api/users.php?action=change_user_password', 'POST', { user_id, new_password });
            if (result.success) {
                Toast.show('Password updated successfully', 'success');
                closeModal(adminChangePasswordModal);
            } else {
                Toast.show(result.error || 'Failed to update password', 'error');
            }
        } catch (err) {
            Toast.show('An error occurred', 'error');
        }
    });

    window.loadUsers = loadUsers;
    window.loadRolesMatrix = loadRolesMatrix;

    return { loadUsers, loadRolesMatrix };
}
