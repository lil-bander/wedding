const form = document.getElementById('rsvpForm');
const confirmation = document.getElementById('confirmation');
const attendance = document.getElementById('attendance');
const guests = document.getElementById('guests');
const nameInput = document.getElementById('name');
const partySection = document.getElementById('partySection');
const partyMembers = document.getElementById('partyMembers');
const menuStatus = document.getElementById('menuStatus');
const retryMenu = document.getElementById('retryMenu');
const button = form.querySelector('button[type="submit"]');
let menu = null;
let pending = null;
let submitting = false;

function updateButton() {
    button.disabled = submitting || (attendance.value === 'yes' && !menu);
}

function makeGuest(index) {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'party-member';
    const legend = document.createElement('legend');
    legend.textContent = index === 0 ? 'Guest 1 — you' : 'Guest ' + (index + 1);
    fieldset.append(legend);
    if (index !== 0) {
        const label = document.createElement('label');
        label.htmlFor = 'guest-name-' + index;
        label.textContent = 'Full name';
        const name = document.createElement('input');
        name.id = label.htmlFor;
        name.type = 'text';
        name.maxLength = 120;
        name.required = true;
        name.className = 'guest-name';
        name.placeholder = 'First and last name';
        fieldset.append(label, name);
    }
    const label = document.createElement('label');
    label.htmlFor = 'guest-meal-' + index;
    label.textContent = 'Entrée choice';
    const select = document.createElement('select');
    select.id = label.htmlFor;
    select.className = 'guest-meal';
    select.required = true;
    select.append(new Option('Select a meal', ''));
    for (const meal of menu) select.append(new Option(meal, meal));
    fieldset.append(label, select);
    return fieldset;
}

const transportation = document.getElementById('transportation');
const hasTransportation = document.getElementById('hasTransportation');
const shuttle = document.getElementById('complimentaryService');
const needsRide = document.getElementById('needsRide');

function updateTransportation() {
    const attending = attendance.value === 'yes';
    transportation.hidden = !attending;
    hasTransportation.disabled = !attending;
    if (!attending) hasTransportation.value = '';

    const askShuttle = attending && hasTransportation.value === 'no';
    shuttle.hidden = !askShuttle;
    needsRide.disabled = !askShuttle;
    if (!askShuttle) needsRide.value = '';
}

hasTransportation.addEventListener('change', updateTransportation);

function updateParty() {
    updateTransportation();
    const attending = attendance.value === 'yes';
    partySection.hidden = !attending;
    guests.disabled = !attending;
    const count = attending && menu ? Number(guests.value) : 0;
    while (partyMembers.children.length > count) partyMembers.lastElementChild.remove();
    while (partyMembers.children.length < count) {
        partyMembers.append(makeGuest(partyMembers.children.length));
    }
    updateButton();
}

async function loadMenu() {
    retryMenu.hidden = true;
    menuStatus.textContent = 'Loading meal choices…';
    try {
        const response = await fetch('/api/menu');
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!Array.isArray(result.meals) || !result.meals.length || !result.meals.every(meal => typeof meal === 'string')) throw new Error();
        menu = result.meals;
        menuStatus.textContent = '';
        updateParty();
    } catch {
        menuStatus.textContent = 'Unable to load the menu. Please try again.';
        retryMenu.hidden = false;
    }
}
attendance.addEventListener('change', updateParty);
guests.addEventListener('change', updateParty);
retryMenu.addEventListener('click', loadMenu);
updateParty();
loadMenu();

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || button.disabled) return;
    const name = nameInput.value.trim();
    const attending = attendance.value === 'yes';
    const party = attending ? Array.from(partyMembers.children, (member, index) => ({
        name: index === 0 ? name : member.querySelector('.guest-name').value.trim(),
        meal: member.querySelector('.guest-meal').value
    })) : [];
    const payload = {
        name,
        attending: attendance.value,
        hasTransportation: attending ? hasTransportation.value : null,
        needsRide: attending && hasTransportation.value === 'no' ? needsRide.value : null,
        guests: attending ? Number(guests.value) : 0,
        message: document.getElementById('message').value.trim(),
        party
    };
    if (!name || party.length !== payload.guests || party.some(member => !member.name || !menu.includes(member.meal))) {
        confirmation.textContent = 'Please enter a name and choose a meal for every attending guest.';
        return;
    }
    const snapshot = JSON.stringify(payload);
    if (!pending || pending.snapshot !== snapshot) pending = { snapshot, id: crypto.randomUUID() };
    submitting = true;
    updateButton();
    button.textContent = 'Submitting…';
    confirmation.textContent = '';
    const controls = Array.from(form.querySelectorAll('input, select, textarea, button')).filter(control => control !== button && !control.disabled);
    controls.forEach(control => control.disabled = true);
    try {
        const response = await fetch('/api/rsvp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, id: pending.id })
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || 'Your RSVP could not be saved.');
        confirmation.textContent = 'Thank you, ' + name + '! Your RSVP has been received.';
        form.reset();
        partyMembers.replaceChildren();
        pending = null;
    } catch (error) {
        confirmation.textContent = 'Your RSVP was not confirmed. ' + (error.message || 'Please try again.');
    } finally {
        controls.forEach(control => control.disabled = false);
        submitting = false;
        updateParty();
        button.textContent = 'Submit RSVP';
    }
});
