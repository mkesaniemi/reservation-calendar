import { useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';
import {
  getWeekRange,
  getCurrentReservations,
  canReplaceReservation,
  isAtLeastNDaysAway,
  countWeeklyShifts,
} from './reservationrules';
import './App.css';

const today = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

const dateKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const monthStart = (offset) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + offset, 1);
};

const monthEnd = (offset) =>
  new Date(monthStart(offset + 1).getTime() - 86400000);

const monthLabel = (d) =>
  d.toLocaleDateString('fi-FI', { month: 'long', year: 'numeric' });

const displayDate = (dateString) => {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('fi-FI', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [people, setPeople] = useState([]);
  const [events, setEvents] = useState([]);
  const [selectedDate, setSelectedDate] = useState(null);
  const [newName, setNewName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [registeredUsers, setRegisteredUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [invitePersonId, setInvitePersonId] = useState('');

  const startDate = dateKey(monthStart(-1));
  const endDate = dateKey(monthEnd(1));
  const eventStartDate = getWeekRange(startDate).monday;
  const eventEndDate = getWeekRange(endDate).sunday;

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((_event, newSession) => {
        setSession(newSession);
        setProfile(null);
      });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    loadCalendarData();
  }, []);

  useEffect(() => {
    if (!session) {
      setProfile(null);
      return;
    }
    loadProfile();
  }, [session]);

  useEffect(() => {
    if (session && profile?.role === 'admin') {
      loadUsers();
    }
  }, [session, profile]);

  async function loadUsers() {
    setUsersLoading(true);
    setError('');

    const { data, error } = await supabase.functions.invoke(
      'manage-users',
      { body: { action: 'list' } }
    );

    if (error) {
      setError(error.message);
    } else if (data?.error) {
      setError(data.error);
    } else {
      setRegisteredUsers(data.users ?? []);
    }

    setUsersLoading(false);
  }

  async function manageUser(userId, action, role = null) {
    const descriptions = {
      suspend: 'Keskeytetäänkö tämä käyttäjä?',
      restore: 'Palautetaanko tämä käyttäjä?',
      set_role: role === 'admin'
        ? 'Muutetaanko käyttäjän rooli ylläpitäjäksi?'
        : 'Muutetaanko käyttäjän rooli tavalliseksi käyttäjäksi?',
    };

    if (!window.confirm(descriptions[action])) return;

    setLoading(true);
    setError('');
    setMessage('');

    const { data, error } = await supabase.functions.invoke(
      'manage-users',
      {
        body: { action, userId, ...(role ? { role } : {}) },
      }
    );

    if (error) {
      setError(error.message);
    } else if (data?.error) {
      setError(data.error);
    } else {
      setMessage('Käyttäjätiedot päivitettiin.');
      await loadUsers();
    }

    setLoading(false);
  }


  async function loadCalendarData() {
    const [peopleResult, eventsResult] = await Promise.all([
      supabase.from('people')
        .select('id, name, active')
        .order('name'),
      supabase.from('reservation_events')
        .select('id, reservation_date, person_id, created_at, people(name)')
        .gte('reservation_date', eventStartDate)
        .lte('reservation_date', eventEndDate)
        .order('id', { ascending: false }),
    ]);

    if (peopleResult.error) setError(peopleResult.error.message);
    else setPeople(peopleResult.data ?? []);

    if (eventsResult.error) setError(eventsResult.error.message);
    else setEvents(eventsResult.data ?? []);
  }

  async function loadProfile() {
    const { data, error } = await supabase
      .from('profiles')
      .select('role, person_id')
      .eq('user_id', session.user.id)
      .single();

    if (error) {
      setError(error.message);
      return;
    }

    setProfile(data);
  }

  const eventsByDate = useMemo(() => {
    const grouped = {};
    for (const event of events) {
      if (!grouped[event.reservation_date]) {
        grouped[event.reservation_date] = [];
      }
      grouped[event.reservation_date].push(event);
    }
    return grouped;
  }, [events]);

  const currentReservations = useMemo(
    () => getCurrentReservations(events),
    [events]
  );

  function historyFor(date) {
    return eventsByDate[dateKey(date)] ?? [];
  }

  function currentBooker(date) {
    const history = historyFor(date);
    if (!history.length) return null;
    return history[0].people?.name ?? 'Vapaa';
  }

  async function changeReservation(cancel = false) {
    if (!session) {
      setError('Kirjaudu sisään muuttaaksesi varausta.');
      return;
    }

    setLoading(true);
    setError('');
    setMessage('');

    const { error } = await supabase.rpc('set_reservation', {
      p_date: selectedDate,
      p_cancel: cancel,
    });

    if (error) {
      setError(error.message);
    } else {
      setMessage(cancel ? 'Varaus peruutettiin.' : 'Varaus tallennettiin.');
      await loadCalendarData();
    }

    setLoading(false);
  }

  async function sendLoginLink(event) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');

    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        shouldCreateUser: false,
        emailRedirectTo: window.location.origin,
      },
    });

    if (error) setError(error.message);
    else setMessage('Jos tilisi on olemassa, kirjautumislinkki on lähetetty.');

    setLoading(false);
  }

  async function inviteUser(event) {
    event.preventDefault();

    const emailAddress = inviteEmail.trim();
    if (!emailAddress) return;

    setLoading(true);
    setError('');
    setMessage('');

    const { data, error } = await supabase.functions.invoke(
      'invite-user',
      {
        body: {
          email: emailAddress,
          personId: invitePersonId,
        }, 
     }
    );

    if (error) {
      setError(error.message);
    } else if (data?.error) {
      setError(data.error);
    } else {
      setMessage(`Kutsu lähetettiin osoitteeseen ${data.invitedEmail}.`);
      setInviteEmail('');
      setInvitePersonId('');
    }

    setLoading(false);
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) setError(error.message);
  }

  async function addPerson(event) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;

    setLoading(true);
    setError('');
    setMessage('');

    const { error } = await supabase.from('people').insert({ name });

    if (error) setError(error.message);
    else {
      setNewName('');
      setMessage(`${name} lisättiin.`);
      await loadCalendarData();
    }
    setLoading(false);
  }

  async function togglePerson(person) {
    const { error } = await supabase
      .from('people')
      .update({ active: !person.active })
      .eq('id', person.id);

    if (error) setError(error.message);
    else await loadCalendarData();
  }

  function renderMonth(offset) {
    const first = monthStart(offset);
    const last = monthEnd(offset);
    const days = [];
    const startWeekday = (first.getDay() + 6) % 7;

    for (let i = 0; i < startWeekday; i++) days.push(null);
    for (let day = 1; day <= last.getDate(); day++) {
      days.push(new Date(first.getFullYear(), first.getMonth(), day));
    }

    const headers = ['Ma', 'Ti', 'Ke', 'To', 'Pe', 'La', 'Su'];

    return (
      <section className="month" key={offset}>
        <h2>{monthLabel(first)}</h2>
        <div className="calendar-grid">
          {headers.map((h) => (
            <div className="weekday" key={h}>{h}</div>
          ))}
          {days.map((date, i) => {
            if (!date) return <div className="day empty-cell" key={`e${i}`} />;

            const key = dateKey(date);
            const booker = currentBooker(date);
            const isToday = key === dateKey(today());
            const isPast = date < today();
            const canBook = !isPast && offset >= 0;
            const label = booker ?? 'Vapaa';

            return (
              <button
                key={key}
                className={[
                  'day',
                  booker && booker !== 'Vapaa' ? 'reserved' : '',
                  isToday ? 'today' : '',
                  isPast ? 'past' : '',
                ].join(' ')}
                onClick={() => setSelectedDate(key)}
                title={`${displayDate(key)}: ${label}`}
              >
                <span className="day-number">{date.getDate()}</span>
                <span className="day-name">
                  {booker ?? (canBook ? 'Vapaa' : '')}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  const selectedHistory = selectedDate
    ? eventsByDate[selectedDate] ?? []
    : [];

  const selectedIsBookable = selectedDate &&
    selectedDate >= dateKey(today()) &&
    selectedDate <= endDate;

  const currentOwnerId = selectedHistory[0]?.person_id ?? null;

  const hasEnoughNotice = selectedDate
    ? isAtLeastNDaysAway(selectedDate, dateKey(today()), 4)
    : false;

  const currentOwnerWeeklyShifts =
    currentOwnerId && selectedDate
      ? countWeeklyShifts(
          currentReservations,
          currentOwnerId,
          selectedDate
        )
      : 0;

  const requesterWeeklyShifts =
    profile?.person_id && selectedDate
      ? countWeeklyShifts(
          currentReservations,
          profile.person_id,
          selectedDate
        )
      : 0;

  const replacementBlockedReasons = [];

  if (!hasEnoughNotice) {
    replacementBlockedReasons.push('Vuoroon on alle neljä päivää.');
  }

  if (currentOwnerWeeklyShifts < 3) {
    replacementBlockedReasons.push(
      `Nykyisellä varaajalla on tällä viikolla liian vähän vuoroja (${currentOwnerWeeklyShifts}). Vähintään kolme vaaditaan.`
    );
  }

  if (currentOwnerWeeklyShifts <= requesterWeeklyShifts + 1) {
    replacementBlockedReasons.push(
      `Vuoromäärät tällä viikolla: nykyisellä varaajalla ${currentOwnerWeeklyShifts}, sinulla ${requesterWeeklyShifts}. Nykyisellä varaajalla on oltava 2 vuoroa enemmän.`
    );
  }

  const canReplaceSelectedReservation = Boolean(
    selectedIsBookable &&
    session &&
    profile?.person_id &&
    currentOwnerId &&
    canReplaceReservation({
      shiftDate: selectedDate,
      todayDate: dateKey(today()),
      currentOwnerId,
      requesterId: profile.person_id,
      currentReservations,
    })
  );

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <h1>Varauskalenteri</h1>
          <p>Jaetut päivittäiset varaukset (alkaen 5.12.2026)</p>
        </div>
        {session ? (
          <div className="account">
            <span>{session.user.email}</span>
            <button className="secondary-button" onClick={signOut}>
              Kirjaudu ulos
            </button>
          </div>
        ) : (
          <span className="visitor-label">Julkinen kalenteri</span>
        )}
      </header>

      <aside className="calendar-info">
        <strong>Varauksen käyttöohje</strong>
        <p>Valitse päivä kalenterista. Varaukset näkyvät nimellä, ja kirjautumalla voit tirtyin ehdoin muuttaa varauksen omaksi tai peruuttaa oman varauksesi.</p>
        <p>Menneiden päivien varauksia ei voi muuttaa. Kalenteri näyttää edellisen, kuluvan ja seuraavan kuukauden.</p>
        <strong>Varattavat vuorot ovat lauantaista 5.12.2026 alkaen, aiemmilla päivillä voi testailla toimintaa.</strong>
      </aside>

      {!session && (
        <section className="login-strip">
          <form onSubmit={sendLoginLink}>
            <label htmlFor="email">Kirjaudu muuttaaksesi varauksia:</label>
            <input
              id="email"
              type="email"
              placeholder="Sähköpostiosoitteesi"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
            <button disabled={loading}>Lähetä kirjautumislinkki</button>
          </form>
        </section>
      )}

      {session && profile?.role === 'admin' && (
        <section className="admin-section">
          <h2>Ylläpitäjä: hallinnoi nimiä</h2>

          {/* Add a new reservation name */}
          <form className="add-person-form" onSubmit={addPerson}>
            <input
              type="text"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="Uusi varausnimi"
              required
            />

            <button disabled={loading}>
              Lisää nimi
            </button>
          </form>

          {/* Invite a user */}
          <h3>Kutsu käyttäjä</h3>

          <form className="add-person-form" onSubmit={inviteUser}>
            <input
              type="email"
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              placeholder="Sähköpostiosoite"
              required
            />

            <select
              value={invitePersonId}
              onChange={e => setInvitePersonId(e.target.value)}
              required
            >
              <option value="">Valitse varausnimi...</option>
              {people.filter(person => person.active).map(person => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>

            <button disabled={loading}>
              Kutsu käyttäjä
            </button>
          </form>

          <div className="admin-people">
            {people.map(person => (
              <div className="admin-person" key={person.id}>
                <span className={!person.active ? 'inactive-name' : ''}>
                  {person.name}
                  {!person.active && ' (ei aktiivinen)'}
                </span>

                <button
                  className="secondary-button"
                  onClick={() => togglePerson(person)}
                  disabled={loading}
                >
                  {person.active ? 'Deaktivoi' : 'Aktivoi uudelleen'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {session && profile?.role === 'admin' && (
        <section className="admin-section">
          <h2>Käyttäjien hallinta</h2>

          <button
            className="secondary-button"
            onClick={loadUsers}
            disabled={usersLoading}
          >
            {usersLoading ? 'Ladataan...' : 'Päivitä käyttäjät'}
          </button>

          {registeredUsers.map(user => {
            const suspended =
              user.banned_until &&
              new Date(user.banned_until) > new Date();

            return (
              <div className="user-row" key={user.id}>
                <div className="user-info">
                  <strong>{user.email}</strong>
                  <span>
                    {user.role === 'admin' ? 'Ylläpitäjä' : 'Käyttäjä'}
                    {' · '}
                    {suspended ? 'Keskeytetty' : 'Aktiivinen'}
                  </span>
                </div>

                <div className="user-actions">
                  <button
                    className="secondary-button"
                    disabled={loading || user.id === session.user.id}
                    onClick={() =>
                      manageUser(
                        user.id,
                        'set_role',
                        user.role === 'admin' ? 'user' : 'admin'
                      )
                    }
                  >
                    {user.role === 'admin' ? 'Tee käyttäjäksi' : 'Tee ylläpitäjäksi'}
                  </button>

                  {suspended ? (
                    <button
                      disabled={loading || user.id === session.user.id}
                      onClick={() => manageUser(user.id, 'restore')}
                    >
                      Palauta
                    </button>
                  ) : (
                    <button
                      className="danger-button"
                      disabled={loading || user.id === session.user.id}
                      onClick={() => manageUser(user.id, 'suspend')}
                    >
                      Keskeytä
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {!usersLoading && registeredUsers.length === 0 && (
            <p>Rekisteröityjä käyttäjiä ei löytynyt.</p>
          )}
        </section>
      )} 


      <div className="legend">
        <span><i className="legend-dot free" /> Vapaa</span>
        <span><i className="legend-dot booked" /> Varattu</span>
        <span><i className="legend-dot current" /> Tänään</span>
      </div>

      <div className="months">
        {renderMonth(-1)}
        {renderMonth(0)}
        {renderMonth(1)}
      </div>

      {selectedDate && (
        <div className="modal-backdrop" onClick={() => setSelectedDate(null)}>
          <section className="date-panel" onClick={e => e.stopPropagation()}>
            <button
              className="close-button"
              onClick={() => setSelectedDate(null)}
            >
              Sulje
            </button>

            <h2>{displayDate(selectedDate)}</h2>
            <p>
              Nykyinen tila: <strong>
                {selectedHistory.length
                  ? selectedHistory[0].people?.name ?? 'Vapaa'
                  : 'Vapaa'}
              </strong>
            </p>

            <h3>Varaushistoria</h3>
            {selectedHistory.length ? (
              <ol className="history-list">
                {selectedHistory.map(event => (
                  <li key={event.id}>
                    {event.people?.name ?? 'Vapaa'}
                  </li>
                ))}
              </ol>
            ) : (
              <p>Ei varaushistoriaa.</p>
            )}


            {selectedIsBookable && (
              <>
                <h3>Vaihda varausta</h3>
                {!session ? (
                  <p>Kirjaudu sisään ylhäällä vaihtaaksesi tätä päivämäärää.</p>
                ) : (
                  <div className="reservation-options">
                    {!profile?.person_id ? (
                      <p>
                        Tilillesi ei ole määritetty varausnimeä.
                        Ota yhteyttä ylläpitäjään.
                      </p>
                    ) : !selectedHistory.length || !selectedHistory[0].person_id ? (
                      <button
                        disabled={loading}
                        onClick={() => changeReservation(false)}
                      >
                        Varaa itselleni
                      </button>
                    ) : selectedHistory[0].person_id === profile.person_id ? (
                      <button
                        disabled={loading}
                        className="empty-button"
                        onClick={() => changeReservation(true)}
                      >
                        Peruuta varaukseni
                      </button>
                    ) : (
                      <>
                        <div className="weekly-workload">
                          <h4>Vuorot tällä viikolla (ma–su)</h4>

                          <div className="weekly-workload-grid">
                            <div className="weekly-workload-item">
                              <span>
                                Nykyinen varaaja:
                                {' '}
                                {selectedHistory[0].people?.name ?? 'Tuntematon'}
                              </span>
                              <strong>
                                {currentOwnerWeeklyShifts}{' '}
                                {currentOwnerWeeklyShifts === 1 ? 'vuoro' : 'vuoroa'}
                              </strong>
                            </div>

                            <div className="weekly-workload-item">
                              <span>Sinä</span>
                              <strong>
                                {requesterWeeklyShifts}{' '}
                                {requesterWeeklyShifts === 1 ? 'vuoro' : 'vuoroa'}
                              </strong>
                            </div>
                          </div>
                        </div>

                        {canReplaceSelectedReservation ? (
                          <button
                            disabled={loading}
                            onClick={() => changeReservation(false)}
                          >
                            Korvaa omalla varauksellani
                          </button>
                        ) : (
                          <div className="replacement-restrictions">
                            <strong>Et voi ottaa tätä vuoroa.</strong>
                            <p>Seuraavat ehdot eivät täyty:</p>
                            <ul>
                              {replacementBlockedReasons.map((reason, index) => (
                                <li key={index}>{reason}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}

            {message && <p className="success">{message}</p>}
            {error && <p className="error">{error}</p>}
          </section>
        </div>
      )}

      {error && !selectedDate && <p className="error global-message">{error}</p>}
      {message && !selectedDate && <p className="success global-message">{message}</p>}
    </main>
  );
}

export default App;
