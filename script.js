// Smooth scroll / navigate from Page 1 to Page 2
function goToPage2() {
  const page2 = document.getElementById('page2');
  if (page2) {
    page2.scrollIntoView({ behavior: 'smooth' });
    history.pushState(null, null, '#page2');
  }
}

// =========================================
// CLIENT AUTHENTICATION STATE & LOGIC
// =========================================
let currentUserToken = localStorage.getItem('phenoix_user_token') || '';
let currentAuthUser = null;

try {
  const storedUser = localStorage.getItem('phenoix_user_data');
  if (storedUser) currentAuthUser = JSON.parse(storedUser);
} catch (e) {}

// Check authentication on startup
window.addEventListener('DOMContentLoaded', () => {
  if (currentUserToken) {
    verifyUserSession();
  } else {
    updateNavAuthState(null);
  }
});

async function verifyUserSession() {
  try {
    const res = await fetch('/api/auth/me', {
      headers: { 'x-user-token': currentUserToken }
    });
    const data = await res.json();
    if (data.success && data.user) {
      currentAuthUser = data.user;
      localStorage.setItem('phenoix_user_data', JSON.stringify(data.user));
      updateNavAuthState(data.user);
      loadUserAppsCount();
    } else {
      logoutUserClean();
    }
  } catch (err) {
    // If offline, use cached user profile if present
    if (currentAuthUser) {
      updateNavAuthState(currentAuthUser);
    }
  }
}

function updateNavAuthState(user) {
  const loggedOutView = document.getElementById('userLoggedOutView');
  const loggedInView = document.getElementById('userLoggedInView');
  const greeting = document.getElementById('navUserName');

  if (user) {
    if (loggedOutView) loggedOutView.style.display = 'none';
    if (loggedInView) loggedInView.style.display = 'flex';
    if (greeting) greeting.textContent = `👤 ${user.name.split(' ')[0]}`;
  } else {
    if (loggedOutView) loggedOutView.style.display = 'flex';
    if (loggedInView) loggedInView.style.display = 'none';
  }
}

function openAuthModal(tab = 'login') {
  const modal = document.getElementById('authModal');
  if (modal) {
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
    switchAuthTab(tab);
  }
}

function closeAuthModal() {
  const modal = document.getElementById('authModal');
  if (modal) {
    modal.classList.remove('active');
    document.body.style.overflow = '';
  }
}

function switchAuthTab(tab) {
  const loginForm = document.getElementById('userLoginForm');
  const regForm = document.getElementById('userRegisterForm');
  const tabLoginBtn = document.getElementById('tabLoginBtn');
  const tabRegBtn = document.getElementById('tabRegisterBtn');

  if (tab === 'login') {
    if (loginForm) loginForm.style.display = 'block';
    if (regForm) regForm.style.display = 'none';
    tabLoginBtn?.classList.add('active');
    tabRegBtn?.classList.remove('active');
    document.getElementById('loginEmail')?.focus();
  } else {
    if (loginForm) loginForm.style.display = 'none';
    if (regForm) regForm.style.display = 'block';
    tabLoginBtn?.classList.remove('active');
    tabRegBtn?.classList.add('active');
    document.getElementById('regName')?.focus();
  }
}

async function handleUserLogin(e) {
  e.preventDefault();
  const btn = document.getElementById('btnLoginSubmit');
  const status = document.getElementById('loginStatusMsg');
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;

  btn.disabled = true;
  btn.textContent = 'SIGNING IN...';
  status.textContent = '';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (data.success) {
      currentUserToken = data.token;
      currentAuthUser = data.user;
      localStorage.setItem('phenoix_user_token', currentUserToken);
      localStorage.setItem('phenoix_user_data', JSON.stringify(data.user));

      status.style.color = '#15803d';
      status.textContent = 'Signed in successfully!';
      updateNavAuthState(data.user);
      loadUserAppsCount();

      setTimeout(() => {
        closeAuthModal();
        document.getElementById('userLoginForm').reset();
      }, 800);
    } else {
      status.style.color = '#dc2626';
      status.textContent = data.message || 'Login failed.';
    }
  } catch (err) {
    status.style.color = '#dc2626';
    status.textContent = 'Network error. Please try again.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'SIGN IN ➔';
  }
}

async function handleUserRegister(e) {
  e.preventDefault();
  const btn = document.getElementById('btnRegSubmit');
  const status = document.getElementById('regStatusMsg');
  const name = document.getElementById('regName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const password = document.getElementById('regPassword').value;

  btn.disabled = true;
  btn.textContent = 'CREATING ACCOUNT...';
  status.textContent = '';

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password })
    });
    const data = await res.json();
    if (data.success) {
      currentUserToken = data.token;
      currentAuthUser = data.user;
      localStorage.setItem('phenoix_user_token', currentUserToken);
      localStorage.setItem('phenoix_user_data', JSON.stringify(data.user));

      status.style.color = '#15803d';
      status.textContent = 'Account created successfully!';
      updateNavAuthState(data.user);
      loadUserAppsCount();

      setTimeout(() => {
        closeAuthModal();
        document.getElementById('userRegisterForm').reset();
      }, 1000);
    } else {
      status.style.color = '#dc2626';
      status.textContent = data.message || 'Registration failed.';
    }
  } catch (err) {
    status.style.color = '#dc2626';
    status.textContent = 'Network error. Please try again.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'CREATE ACCOUNT ➔';
  }
}

async function logoutUser() {
  try {
    if (currentUserToken) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'x-user-token': currentUserToken }
      });
    }
  } catch (e) {}
  logoutUserClean();
}

function logoutUserClean() {
  currentUserToken = '';
  currentAuthUser = null;
  localStorage.removeItem('phenoix_user_token');
  localStorage.removeItem('phenoix_user_data');
  updateNavAuthState(null);
}

// Load Application Count for Logged-In User
async function loadUserAppsCount() {
  if (!currentUserToken) return;
  try {
    const res = await fetch('/api/user/applications', {
      headers: { 'x-user-token': currentUserToken }
    });
    const data = await res.json();
    if (data.success && data.applications) {
      const countSpan = document.getElementById('userAppsCount');
      if (countSpan) countSpan.textContent = data.applications.length;
    }
  } catch (e) {}
}

// Open My Applications Modal
async function openMyAppsModal() {
  const modal = document.getElementById('myAppsModal');
  const container = document.getElementById('userAppsList');
  if (modal) {
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
  }

  if (!currentUserToken) {
    container.innerHTML = '<p style="text-align:center; padding:20px;">Please sign in to view applications.</p>';
    return;
  }

  container.innerHTML = '<p style="text-align:center; padding:20px;">Loading your applications...</p>';

  try {
    const res = await fetch('/api/user/applications', {
      headers: { 'x-user-token': currentUserToken }
    });
    const data = await res.json();
    if (data.success && data.applications && data.applications.length > 0) {
      container.innerHTML = '';
      data.applications.forEach(app => {
        const dateStr = new Date(app.created_at).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' });
        const card = document.createElement('div');
        card.className = 'app-track-card';
        card.innerHTML = `
          <div class="app-track-info">
            <h4>#${app.id} • ${escapeHtml(app.project_type)}</h4>
            <p>Submitted on ${dateStr} • ${escapeHtml(app.budget || 'Standard Dimensions')}</p>
          </div>
          <div>
            <span class="app-status-badge st-${escapeHtml(app.status).replace(/\s+/g, '')}">${escapeHtml(app.status)}</span>
          </div>
        `;
        container.appendChild(card);
      });
      const countSpan = document.getElementById('userAppsCount');
      if (countSpan) countSpan.textContent = data.applications.length;
    } else {
      container.innerHTML = '<p style="text-align:center; padding:30px; color:#71717a;">No drawing applications submitted yet. Click Apply to start your first blueprint!</p>';
    }
  } catch (err) {
    container.innerHTML = '<p style="text-align:center; padding:20px; color:#dc2626;">Could not load applications. Please try again.</p>';
  }
}

function closeMyAppsModal() {
  const modal = document.getElementById('myAppsModal');
  if (modal) {
    modal.classList.remove('active');
    document.body.style.overflow = '';
  }
}

// =========================================
// DRAWING APPLICATION MODAL
// =========================================
function openApplyModal(drawingType) {
  const modal = document.getElementById('applyModal');
  const title = document.getElementById('modalDrawingTitle');
  const inputType = document.getElementById('formProjectType');
  const statusMsg = document.getElementById('modalStatusMsg');

  if (title) title.textContent = `Apply for ${drawingType}`;
  if (inputType) inputType.value = drawingType;
  if (statusMsg) {
    statusMsg.textContent = '';
    statusMsg.className = 'modal-status';
  }

  // Pre-fill user info if logged in!
  if (currentAuthUser) {
    const nameField = document.getElementById('clientName');
    const emailField = document.getElementById('clientEmail');
    if (nameField && !nameField.value) nameField.value = currentAuthUser.name;
    if (emailField && !emailField.value) emailField.value = currentAuthUser.email;
  }

  if (modal) {
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
    setTimeout(() => {
      document.getElementById('clientName')?.focus();
    }, 100);
  }
}

function closeApplyModal() {
  const modal = document.getElementById('applyModal');
  if (modal) {
    modal.classList.remove('active');
    document.body.style.overflow = '';
  }
}

// Close modals on clicking outside or Esc key
window.addEventListener('click', e => {
  if (e.target.id === 'applyModal') closeApplyModal();
  if (e.target.id === 'authModal') closeAuthModal();
  if (e.target.id === 'myAppsModal') closeMyAppsModal();
});

window.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    closeApplyModal();
    closeAuthModal();
    closeMyAppsModal();
  }
});

// Handle Drawing Application Submission
async function submitDrawingApplication(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('btnModalSubmit');
  const statusMsg = document.getElementById('modalStatusMsg');

  const name = document.getElementById('clientName').value.trim();
  const email = document.getElementById('clientEmail').value.trim();
  const project_type = document.getElementById('formProjectType').value;
  const dimensions = document.getElementById('clientDimensions').value.trim();
  const notes = document.getElementById('clientNotes').value.trim();

  if (!name || !email) {
    alert('Please enter your name and email address.');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting Application...';
  statusMsg.style.color = '#3f3f46';
  statusMsg.textContent = 'Saving your drawing application...';

  const fullMessage = `Site Dimensions/Area: ${dimensions || 'Not specified'}\n\nClient Requirements:\n${notes || 'Standard drawing requirements'}`;

  const headers = { 'Content-Type': 'application/json' };
  if (currentUserToken) {
    headers['x-user-token'] = currentUserToken;
  }

  try {
    const res = await fetch('/api/enquiries', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name,
        email,
        project_type,
        budget: dimensions,
        message: fullMessage,
        source: 'Website Drawing Application'
      })
    });

    const data = await res.json();
    if (data.success) {
      statusMsg.style.color = '#15803d';
      statusMsg.innerHTML = `✅ <b>Success!</b> Application #${data.id} submitted. Our engineering team will review and reply to <b>${escapeHtml(email)}</b>.`;
      document.getElementById('drawingApplyForm').reset();
      loadUserAppsCount();

      setTimeout(() => {
        closeApplyModal();
      }, 2500);
    } else {
      throw new Error(data.message || 'Submission error');
    }
  } catch (err) {
    // Graceful fallback to email client
    statusMsg.style.color = '#b45309';
    statusMsg.textContent = 'Application prepared! Opening email client to send to phenoixdesign54@gmail.com...';

    const subject = encodeURIComponent(`Drawing Application: ${project_type} - ${name}`);
    const body = encodeURIComponent(
      `Hi Phenoix Design,\n\nI am applying for:\nService: ${project_type}\nName: ${name}\nEmail: ${email}\nDimensions: ${dimensions}\n\nNotes:\n${notes}`
    );
    window.location.href = `mailto:phenoixdesign54@gmail.com?subject=${subject}&body=${body}`;
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'SUBMIT APPLICATION ↗';
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
