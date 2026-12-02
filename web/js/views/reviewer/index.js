// Reviewer area: review queue, students, student profile and the grading workspace.
// Open to reviewers (assigned students only) and admins (all students, or "Only my students").
import { renderQueue } from './queue.js';
import { renderStudents } from './students.js';
import { renderStudent } from './student.js';
import { renderGrade } from './grade.js';

export function register({ route, go }) {
  const roles = ['reviewer', 'admin'];
  route('/review', { roles, title: 'Review queue' }, (main, ctx) => renderQueue(main, ctx, go));
  route('/review/students', { roles, title: 'Students' }, (main, ctx) => renderStudents(main, ctx, go));
  route('/review/student/:id', { roles, title: 'Student' }, (main, ctx) => renderStudent(main, ctx, go));
  route('/review/submission/:id', { roles, title: 'Grade submission' }, (main, ctx) => renderGrade(main, ctx, go));
}
