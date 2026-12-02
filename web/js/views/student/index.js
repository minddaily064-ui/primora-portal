// Student area entry: dashboard, module player, research profile.
import { renderDashboard } from './dashboard.js';
import { renderModule } from './module.js';
import { renderResearch } from './research.js';

export function register({ route, loadSession }) {
  route('/student', { roles: ['student'], title: 'Dashboard' }, (main, ctx) => renderDashboard(main, ctx));
  route('/student/module/:id', { roles: ['student'], title: 'Module' }, (main, ctx) => renderModule(main, ctx));
  route('/student/research', { roles: ['student'], title: 'My research' }, (main, ctx) => renderResearch(main, ctx, { loadSession }));
}
