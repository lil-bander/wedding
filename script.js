const form = document.getElementById('rsvpForm');
const confirmation = document.getElementById('confirmation');
const attendance = document.getElementById('attendance');
const guests = document.getElementById('guests');
const button = form.querySelector('button[type="submit"]');
let pending = null;

function updateGuests() {
    const declined = attendance.value === 'no';
    guests.disabled = declined;
    guests.value = declined ? '0' : (Number(guests.value) < 1 ? '1' : guests.value);
}
attendance.addEventListener('change', updateGuests);
updateGuests();

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const payload = {
        name: document.getElementById('name').value.trim(),
        attending: attendance.value,
        guests: attendance.value === 'no' ? 0 : Number(guests.value),
        message: document.getElementById('message').value.trim()
    };
    if (!payload.name) {
        confirmation.textContent = 'Please enter your name.';
        return;
    }
    const snapshot = JSON.stringify(payload);
    if (!pending || pending.snapshot !== snapshot) pending = { snapshot, id: crypto.randomUUID() };
    button.disabled = true;
    button.textContent = 'Submitting…';
    confirmation.textContent = '';
    try {
        const response = await fetch('/api/rsvp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, id: pending.id })
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || 'Your RSVP could not be saved.');
        confirmation.textContent = 'Thank you, ' + payload.name + '! Your RSVP has been received.';
        form.reset();
        updateGuests();
        pending = null;
    } catch (error) {
        confirmation.textContent = 'Your RSVP was not confirmed. ' + (error.message || 'Please try again.');
    } finally {
        button.disabled = false;
        button.textContent = 'Submit RSVP';
    }
});
