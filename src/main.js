import { createGiftBoard } from './gift-board.js';
import { clearWorkflows } from './workflows.js';
import { setupIconPicker } from './icon-picker.js';
import { createGoalCanvas } from './goal-canvas.js';
import { createTaskBoard } from './task-board.js';
import { setupActivities } from './activities.js';
import { setupShell } from './shell.js';
import { setupBell } from './bell.js';
import { setupPermissions } from './permissions.js';
import { $ } from './ui.js';
import { createSession } from './session.js';
import { createCalendar } from './calendar.js';
import { createPlans } from './plans.js';
setupIconPicker();

let restoreGifts, restoreTasks = false,
  restoreGoals;
const auth = createSession({
  clear() {
    clearWorkflows();
    clearActivities();
    shell.clear();
    bell.clear();
    clearPermissions();
    goals.clear();
    gifts.clear();
    tasks.clear();
    plans.clear();
    calendar.clear();
  },
  restore(view) {
    restoreGifts = view?.gifts;
    restoreGoals = view?.goals;
    restoreTasks = view?.tasks === true;
    return calendar.restore(view);
  },
  readView: () => ({
    selected: calendar.selected,
    quarter: calendar.quarter,
    activeList: plans.activeList,
    gifts: $('giftBoard').hidden ? null : gifts.scope,
    goals: $('goalBoard').hidden ? null : goals.selected,
    tasks: !$('taskBoard').hidden,
    plans: !$('board').hidden,
  }),
  display(on) {
    plans.showPlans(on);
    calendar.draw();
    if (restoreGifts && !on) gifts.open(restoreGifts);
    else if (restoreGoals && !on) goals.open(restoreGoals);
    else if (restoreTasks && !on) tasks.open();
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
  if (!$('goalBoard').hidden) return goals.open();
  if (!$('taskBoard').hidden) return tasks.refresh();
  if (!$('giftBoard').hidden) return gifts.refresh();
  if (plans.modern && !$('board').hidden) return showPlans(true);
  save();
};
const clearPermissions = setupPermissions(auth, () => save());
const tasks = createTaskBoard(auth, () => bell.refresh(), plans.browser);
$('showTasks').onclick = () => tasks.open();
const gifts = createGiftBoard(auth, plans.browser, () => bell.refresh());
$('showGifts').onclick = () => {
  if (leaveTasks() && tasks.canOpen()) gifts.open();
};
const bell = setupBell(auth, plans, calendar, tasks, () => goals, (id) => {
  if (!$('taskBoard').hidden) return tasks.reward(id);
  if (!$('goalBoard').hidden) return goals.reward(id);
  return gifts.reward(id);
});
const goals = createGoalCanvas(auth, () => bell.refresh(), plans.browser);
document.addEventListener('occurrencechange', () => {
  bell.refresh();
  if (!$('goalBoard').hidden) goals.open();
});
$('showGoals').onclick = () => {
  if (!leaveTasks() || !tasks.canOpen()) return;
  goals.open();
};
const shell = setupShell(auth, bell);
const clearActivities = setupActivities(auth, calendar);
auth.start();
