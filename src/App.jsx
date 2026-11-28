
import { useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';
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
  d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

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
      suspend: 'Suspend this user?',
      restore: 'Restore this user?',
      set_role: `Change this user's role to ${role}?`,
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
      setMessage('User updated successfully.');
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
        .gte('reservation_date', startDate)
        .lte('reservation_date', endDate)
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

  function historyFor(date) {
    return eventsByDate[dateKey(date)] ?? [];
  }

  function currentBooker(date) {
    const history = historyFor(date);
    if (!history.length) return null;
    return history[0].people?.name ?? 'Empty';
  }

  async function changeReservation(cancel = false) {
    if (!session) {
      setError('Please sign in to change a reservation.');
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
      setMessage(
        cancel ? 'Reservation cancelled.' : 'Reservation saved.'
      );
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
    else setMessage('If your account exists, a login link has been sent.');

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
      setMessage(`Invitation sent to ${data.invitedEmail}.`);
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
      setMessage(`${name} added.`);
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

    const headers = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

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
            const label = booker ?? 'Empty';

            return (
              <button
                key={key}
                className={[
                  'day',
                  booker && booker !== 'Empty' ? 'reserved' : '',
                  isToday ? 'today' : '',
                  isPast ? 'past' : '',
                ].join(' ')}
                onClick={() => setSelectedDate(key)}
                title={`${key}: ${label}`}
              >
                <span className="day-number">{date.getDate()}</span>
                <span className="day-name">
                  {booker ?? (canBook ? 'Empty' : '')}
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

  return (
    <main className="app">
      <header className="topbar">
        <div>
          <h1>Reservation Calendar</h1>
          <p>Shared daily reservations</p>
        </div>
        {session ? (
          <div className="account">
            <span>{session.user.email}</span>
            <button className="secondary-button" onClick={signOut}>
              Sign out
            </button>
          </div>
        ) : (
          <span className="visitor-label">Public calendar</span>
        )}
      </header>

      {!session && (
        <section className="login-strip">
          <form onSubmit={sendLoginLink}>
            <label htmlFor="email">Sign in to change reservations:</label>
            <input
              id="email"
              type="email"
              placeholder="Your email address"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
            <button disabled={loading}>Send login link</button>
          </form>
        </section>
      )}

      {session && profile?.role === 'admin' && (
        <section className="admin-section">
          <h2>Administrator: manage names</h2>

          {/* Add a new reservation name */}
          <form className="add-person-form" onSubmit={addPerson}>
            <input
              type="text"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="New reservation name"
              required
            />

            <button disabled={loading}>
              Add name
            </button>
          </form>

          {/* Invite a user */}
          <h3>Invite a user</h3>

          <form className="add-person-form" onSubmit={inviteUser}>
            <input
              type="email"
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              placeholder="Email address"
              required
            />

            <select
              value={invitePersonId}
              onChange={e => setInvitePersonId(e.target.value)}
              required
            >
              <option value="">Select reservation name...</option>
              {people.filter(person => person.active).map(person => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>

            <button disabled={loading}>
              Invite user
            </button>
          </form>

          <div className="admin-people">
            {people.map(person => (
              <div className="admin-person" key={person.id}>
                <span className={!person.active ? 'inactive-name' : ''}>
                  {person.name}
                  {!person.active && ' (inactive)'}
                </span>

                <button
                  className="secondary-button"
                  onClick={() => togglePerson(person)}
                  disabled={loading}
                >
                  {person.active ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {session && profile?.role === 'admin' && (
        <section className="admin-section">
          <h2>User management</h2>

          <button
            className="secondary-button"
            onClick={loadUsers}
            disabled={usersLoading}
          >
            {usersLoading ? 'Loading...' : 'Refresh users'}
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
                    {user.role === 'admin' ? 'Administrator' : 'User'}
                    {' · '}
                    {suspended ? 'Suspended' : 'Active'}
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
                    {user.role === 'admin' ? 'Make user' : 'Make admin'}
                  </button>

                  {suspended ? (
                    <button
                      disabled={loading || user.id === session.user.id}
                      onClick={() => manageUser(user.id, 'restore')}
                    >
                      Restore
                    </button>
                  ) : (
                    <button
                      className="danger-button"
                      disabled={loading || user.id === session.user.id}
                      onClick={() => manageUser(user.id, 'suspend')}
                    >
                      Suspend
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {!usersLoading && registeredUsers.length === 0 && (
            <p>No registered users found.</p>
          )}
        </section>
      )} 


      <div className="legend">
        <span><i className="legend-dot free" /> Empty</span>
        <span><i className="legend-dot booked" /> Reserved</span>
        <span><i className="legend-dot current" /> Today</span>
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
              Close
            </button>

            <h2>{selectedDate}</h2>
            <p>
              Current status: <strong>
                {selectedHistory.length
                  ? selectedHistory[0].people?.name ?? 'Empty'
                  : 'Empty'}
              </strong>
            </p>

            <h3>Reservation history</h3>
            {selectedHistory.length ? (
              <ol className="history-list">
                {selectedHistory.map(event => (
                  <li key={event.id}>
                    {event.people?.name ?? 'Empty'}
                  </li>
                ))}
              </ol>
            ) : (
              <p>No reservation history.</p>
            )}


            {selectedIsBookable && (
              <>
                <h3>Change reservation</h3>
                {!session ? (
                  <p>Please sign in above to change this date.</p>
                ) : (
                  <div className="reservation-options">
                    {!profile?.person_id ? (
                      <p>
                        Your account has no assigned reservation name.
                        Please contact an administrator.
                      </p>
                    ) : !selectedHistory.length || !selectedHistory[0].person_id ? (
                      <button
                        disabled={loading}
                        onClick={() => changeReservation(false)}
                      >
                        Reserve for myself
                      </button>
                    ) : selectedHistory[0].person_id === profile.person_id ? (
                      <button
                        disabled={loading}
                        className="empty-button"
                        onClick={() => changeReservation(true)}
                      >
                        Cancel my reservation
                      </button>
                    ) : (
                      <button
                        disabled={loading}
                        onClick={() => changeReservation(false)}
                      >
                        Replace with my reservation
                      </button>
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
