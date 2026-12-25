import { $ } from './ui.js';
import { createSession } from './session.js';
import { createCalendar } from './calendar.js';
import { createPlans } from './plans.js';
const auth = createSession({
  clear() {
    plans.clear();
    calendar.clear();
  },
  restore: (view) => calendar.restore(view),
  readView: () => ({
    selected: calendar.selected,
    activeList: plans.activeList,
    plans: !$('board').hidden,
  }),
  display(on) {
    plans.showPlans(on);
    calendar.draw();
  },
});
const plans = createPlans(auth);
const calendar = createCalendar(auth, plans);
const { showPlans } = plans;
const { save } = calendar;
$('showPlans').onclick = () => {
  showPlans(true);
  save();
};
$('showCal').onclick = () => {
  if (location.hash === '#plany')
    history.replaceState(null, '', location.pathname + location.search);
  showPlans(false);
  save();
};

$('refresh').onclick = () => save();
auth.start();
