const status = document.getElementById('status');
const refresh = document.getElementById('refresh');
async function loadResponses() {
    refresh.disabled = true;
    status.textContent = 'Loading responses…';
    try {
        const response = await fetch('/api/rsvps', { cache: 'no-store' });
        if (!response.ok) throw new Error('Unable to load responses.');
        const { rsvps } = await response.json();
        const attending = rsvps.filter(row => row.attending === 'yes');
        document.getElementById('totalResponses').textContent = rsvps.length;
        document.getElementById('attendance').textContent = attending.length;
        document.getElementById('notAttending').textContent = rsvps.length - attending.length;
        document.getElementById('totalGuests').textContent = attending.reduce((sum, row) => sum + row.guests, 0);
        const table = document.getElementById('responses');
        table.replaceChildren();
        for (const row of rsvps) {
            const tr = document.createElement('tr');
            for (const value of [row.name, row.attending === 'yes' ? 'Yes' : 'No', row.guests, row.message, new Date(row.created_at).toLocaleString()]) {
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
