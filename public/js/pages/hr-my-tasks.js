import { taskList } from './admin-tasks.js';

export default (root, ctx) => taskList(root, ctx, { mine: true });
