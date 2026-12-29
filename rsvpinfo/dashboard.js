const status = document.getElementById('status');
const refresh = document.getElementById('refresh');
function transportationAnswer(row) {
    if (row.attending === 'no') return '—';
    if (row.hasTransportation === null) return 'Not collected';
    if (row.hasTransportation === 'yes') return 'Has a ride';
    return row.needsRide === 'yes' ? 'Needs a ride · Interested in shuttle' : 'Needs a ride · Declined shuttle';
}

async function loadResponses() {
    refresh.disabled = true;
    status.textContent = 'Loading responses…';
    try {
        const response = await fetch('/api/rsvps', { cache: 'no-store' });
        if (!response.ok) throw new Error('Unable to load responses.');
        const { rsvps, meals } = await response.json();
        const attending = rsvps.filter(row => row.attending === 'yes');
        document.getElementById('totalResponses').textContent = rsvps.length;
        document.getElementById('attendance').textContent = attending.length;
        document.getElementById('notAttending').textContent = rsvps.length - attending.length;
        document.getElementById('totalGuests').textContent = attending.reduce((sum, row) => sum + row.guests, 0);
        const counts = new Map(meals.map(meal => [meal, 0]));
        let missing = 0;
        for (const row of attending) {
            const party = row.party || [];
            missing += Math.max(0, row.guests - party.length);
            for (const guest of party) counts.set(guest.meal, (counts.get(guest.meal) || 0) + 1);
        }
        const totals = document.getElementById('mealTotals');
        totals.replaceChildren();
        for (const [meal, count] of counts) {
            const card = document.createElement('div');
            card.className = 'card';
            const title = document.createElement('h3');
            title.textContent = meal;
            const amount = document.createElement('p');
            amount.textContent = count;
            card.append(title, amount);
            totals.append(card);
        }
        document.getElementById('missingMeals').textContent = missing ? missing + ' guest(s) have no recorded meal choice (older RSVP).' : '';
        const table = document.getElementById('responses');
        table.replaceChildren();
        for (const row of rsvps) {
            const tr = document.createElement('tr');
            const partyText = row.attending === 'no' ? '—' : row.party ? row.party.map(guest => guest.name + ' — ' + guest.meal).join('\n') : 'Not collected';
            for (const value of [row.name, row.attending === 'yes' ? 'Yes' : 'No', row.guests, partyText, transportationAnswer(row), row.message, new Date(row.created_at).toLocaleString()]) {
                const td = document.createElement('td');
                td.textContent = value;
                tr.append(td);
            }
            table.append(tr);
        }
        status.textContent = rsvps.length ? 'Responses updated.' : 'No responses yet.';
    } catch (error) {
        status.textContent = error.message;
    } finally {
        refresh.disabled = false;
    }
}
refresh.addEventListener('click', loadResponses);
loadResponses();
