// Admin console entry: registers all #/admin routes.
import { renderOverview } from './overview.js';
import { renderUsers } from './users.js';
import { renderCurriculum } from './curriculum.js';
import { renderModuleEditor } from './module-editor.js';
import { renderSafeguarding } from './safeguarding.js';
import { renderSettings } from './settings.js';
import { renderStorage } from './storage.js';

export function register(deps) {
  const { route } = deps;
  const R = ['admin'];
  const wrap = (fn) => async (main, ctx) => {
    main.classList.add('adm-page');
    return fn(main, ctx, deps);
  };
  route('/admin', { roles: R, title: 'Admin overview' }, wrap(renderOverview));
  route('/admin/users', { roles: R, title: 'People' }, wrap(renderUsers));
  route('/admin/curriculum', { roles: R, title: 'Curriculum' }, wrap(renderCurriculum));
  route('/admin/curriculum/module/:id', { roles: R, title: 'Edit module' }, wrap(renderModuleEditor));
  route('/admin/curriculum/new/:tierId', { roles: R, title: 'New module' }, wrap(renderModuleEditor));
  route('/admin/safeguarding', { roles: R, title: 'Safeguarding' }, wrap(renderSafeguarding));
  route('/admin/storage', { roles: R, title: 'Storage' }, wrap(renderStorage));
  route('/admin/settings', { roles: R, title: 'Settings' }, wrap(renderSettings));
}
