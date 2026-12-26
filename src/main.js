import { setupActivities } from './activities.js';
import { setupShell } from './shell.js';
import { setupBell } from './bell.js';
import { setupPermissions } from './permissions.js';
import { $ } from './ui.js';
import { createSession } from './session.js';
import { createCalendar } from './calendar.js';
import { createPlans } from './plans.js';
const auth = createSession({
  clear() {
    clearActivities();
    shell.clear();
    bell.clear();
    clearPermissions();
    plans.clear();
    calendar.clear();
  },
  restore: (view) => calendar.restore(view),
  readView: () => ({
    selected: calendar.selected,
    quarter: calendar.quarter,
    activeList: plans.activeList,
    plans: !$('board').hidden,
  }),
  display(on) {
    plans.showPlans(on);
    calendar.draw();
    queueMicrotask(bell.refresh);
    shell.load();
  },
});
const plans = createPlans(auth);
const calendar = createCalendar(auth, plans);
const { showPlans } = plans;
const { save } = calendar;
$('showPlans').onclick = () => {
  showPlans(true);
  if (!plans.modern) save();
};
$('showCal').onclick = () => {
  if (location.hash === '#plany')
    history.replaceState(null, '', location.pathname + location.search);
  showPlans(false);
  save();
};

$('refresh').onclick = () => {
  bell.refresh();
  save();
};
const clearPermissions = setupPermissions(auth, () => save());
const bell = setupBell(auth, plans, calendar);
const shell = setupShell(auth, bell);
const clearActivities = setupActivities(auth, calendar);
auth.start();
