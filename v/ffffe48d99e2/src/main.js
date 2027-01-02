import { reconnectReward } from './reward-board.js';
import { calendarChecks } from './calendar-checks.js';
import { draftCenter } from './draft-center.js';
import { startDraftSync } from './draft-sync.js';
import { openGiftStock } from './gift-stock.js';
import { createBrowser } from './idea-browser.js';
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
  reconnected: refreshAfterOutage,
  clear() {
    resetSync();
    checks.clear();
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
    week: calendar.week,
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
    queueMicrotask(syncDrafts);
    queueMicrotask(checks.refresh);
    shell.load();
  },
});
const plans = createPlans(auth);
const checks = calendarChecks(auth, $('calendarChecks'));
const calendar = createCalendar(checks.auth, plans);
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

// A background response must not replace an editor opened while the request was in flight.
const edited = new WeakSet();
function markEdited(event) {
  const part = event.target.closest('form, [contenteditable], input, textarea, select');
  if (part) edited.add(part);
  if (event.target.form) edited.add(event.target.form);
}
for (const type of ['input', 'change']) document.addEventListener(type, markEdited, true);
document.addEventListener('click', (event) => {
  const form = event.target.closest('#add, #book, form[data-link]');
  if (form) edited.add(form);
}, true);
let syncVersion = 0;
function resetSync() {
  syncVersion++;
  $('syncNotice').hidden = true;
  $('syncMessage').textContent = '';
}
window.addEventListener('offline', resetSync);
$('tabs').addEventListener('click', (event) => {
  if (event.target.closest('button[id^="show"]')) resetSync();
}, true);
const currentPane = () => document.querySelector('main:not([hidden]), #board:not([hidden]), #taskBoard:not([hidden]), #giftBoard:not([hidden]), #goalBoard:not([hidden])');
function editing(pane) {
  return Boolean(document.querySelector('dialog[open]') ||
    pane.querySelector('#ideaForm, #book, .series-editor:not([hidden]), #add[data-restored], [inert], [data-retry]') ||
    [...pane.querySelectorAll('form, input, textarea, select, [contenteditable]')].some(el => edited.has(el)));
}
async function refreshAfterOutage() {
  resetSync();
  const version = syncVersion;
  const identity = auth.current;
  const pane = currentPane();
  if (!identity || !pane) return;
  const valid = () => version === syncVersion && auth.current === identity &&
    navigator.onLine && currentPane() === pane;
  const notice = message => {
    if (!valid()) return;
    $('syncMessage').textContent = message;
    $('syncNotice').hidden = false;
  };
  bell.refresh();
  try {
    if (document.querySelector('.rw-dialog[open]') && await reconnectReward(valid)) return;
    if (pane.matches('main') && ($('book') || !document.querySelector('dialog[open]:not(#daySheet)'))) {
      const result = await calendar.reconnect(valid, () => editing(pane));
      if (result === 'updated') return;
      if (result === 'revoked')
        return notice('Oprávnění se změnila. Rozpracovaný formulář zůstal otevřený, odeslání je zablokované.');
    } else if (!editing(pane) && !document.hidden) {
      if (pane === $('taskBoard') && tasks.refreshList()) return;
      if (pane === $('giftBoard') && gifts.scope !== 'stock') return gifts.refresh();
      if (pane === $('board') && plans.modern) return showPlans(true);
    }
    notice('Připojení je zpět. Přehled může být zastaralý. Před obnovením si ulož rozepsané změny.');
  } catch (error) {
    if (!valid()) return;
    if (error.status === 401 || error.status === 403)
      return auth.logout('Přístup už nelze ověřit. Přihlas se prosím znovu.');
    notice('Přehled se nepodařilo aktualizovat. Zkontroluj připojení a zkus to znovu.');
  }
}
$('syncRefresh').onclick = () => $('refresh').click();
$('refresh').onclick = () => {
  const pane = currentPane();
  const pendingBooking = pane?.querySelector('#book[data-rejected], #book[data-uncertain]');
  if ((pendingBooking || (!$('syncNotice').hidden && pane && (editing(pane) || pane === $('goalBoard')))) &&
      !confirm('Obnovit přehled? Neuložené změny ve formuláři se mohou ztratit.')) return;
  resetSync();
  bell.refresh();
  if (!$('goalBoard').hidden) return goals.open();
  if (!$('taskBoard').hidden) return tasks.refresh();
  if (!$('giftBoard').hidden) return gifts.refresh();
  if (plans.modern && !$('board').hidden) return showPlans(true);
  save();
};
const clearPermissions = setupPermissions(auth, () => save());
const tasks = createTaskBoard(auth, () => bell.refresh(), plans.browser, goal => { if (leaveTasks()) goals.open(goal.tree,goal.node); });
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
const goals = createGoalCanvas(auth, () => bell.refresh(), plans.browser, node => tasks.forGoal(node));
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
const syncDrafts = startDraftSync(auth);
$('myDrafts').onclick = () => {
  $('preferences').close();
  draftCenter(auth, {
    merge: calendar.resumeCollision,
    replacement: calendar.resumeCollision,
    series: row => leaveTasks() ? calendar.resumeSeries(row) : false,
    booking: row => leaveTasks() ? calendar.resumeBooking(row) : false,
    offer: row => leaveTasks() ? calendar.resumeOffer(row) : false,
    idea: row => createBrowser(auth).resume(row),
    gift: row => openGiftStock(auth, plans.browser, { resume: row }),
    task: tasks.resume,
    tree: goals.resume,
    goal: goals.resume,
  });
};
auth.start();
