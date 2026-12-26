import { createTaskBoard } from './task-board.js';
import { setupActivities } from './activities.js';
import { setupShell } from './shell.js';
import { setupBell } from './bell.js';
import { setupPermissions } from './permissions.js';
import { $ } from './ui.js';
import { createSession } from './session.js';
import { createCalendar } from './calendar.js';
import { createPlans } from './plans.js';
let restoreTasks = false;
const auth = createSession({
  clear() {
    clearActivities();
    shell.clear();
    bell.clear();
    clearPermissions();
    tasks.clear();
    plans.clear();
    calendar.clear();
  },
  restore(view) {
    restoreTasks = view?.tasks === true;
    return calendar.restore(view);
  },
  readView: () => ({
    selected: calendar.selected,
    quarter: calendar.quarter,
    activeList: plans.activeList,
    tasks: !$('taskBoard').hidden,
    plans: !$('board').hidden,
  }),
  display(on) {
    plans.showPlans(on);
    calendar.draw();
    if (restoreTasks && !on) tasks.open();
    queueMicrotask(bell.refresh);
    shell.load();
  },
});
const plans = createPlans(auth);
const calendar = createCalendar(auth, plans);
const { showPlans } = plans;
const { save } = calendar;
function leaveTasks() {
  if ($('taskBoard').hidden) return true;
  if (!tasks.canOpen()) return false;
  tasks.clear();
  return true;
}
$('showPlans').onclick = () => {
  if (!leaveTasks()) return;
  showPlans(true);
  if (!plans.modern) save();
};
$('showCal').onclick = () => {
  if (!leaveTasks()) return;
  if (location.hash === '#plany')
    history.replaceState(null, '', location.pathname + location.search);
  showPlans(false);
  save();
};

$('refresh').onclick = () => {
  bell.refresh();
  if (!$('taskBoard').hidden) return tasks.refresh();
  save();
};
const clearPermissions = setupPermissions(auth, () => save());
const tasks = createTaskBoard(auth, () => bell.refresh(), plans.browser);
$('showTasks').onclick = () => tasks.open();
const bell = setupBell(auth, plans, calendar, tasks);
const shell = setupShell(auth, bell);
const clearActivities = setupActivities(auth, calendar);
auth.start();
