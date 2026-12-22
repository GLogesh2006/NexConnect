/* ============================================================================
   RemoteConnect Pro — Login & Registration Page Logic
   ============================================================================ */

document.addEventListener('DOMContentLoaded', () => {
  // Password visibility toggles
  document.querySelectorAll('.toggle-pw').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      input.type = input.type === 'password' ? 'text' : 'password';
    });
  });

  // Redirect already authenticated users
  if (window.API.getToken()) {
    window.location.href = '/dashboard.html';
    return;
  }

  // Login Form
  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      const emailErr = document.getElementById('email-error');
      const pwErr = document.getElementById('password-error');
      const formErr = document.getElementById('form-error');
      const btn = document.getElementById('submit-btn');

      emailErr.textContent = '';
      pwErr.textContent = '';
      formErr.textContent = '';

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        emailErr.textContent = 'Please enter a valid email address.';
        return;
      }
      if (!password) {
        pwErr.textContent = 'Password is required.';
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Signing in...';
      try {
        const res = await window.API.post('/api/auth/login', { email, password });
        window.API.setSession(res.token, res.user);
        window.UI.toast('Welcome back! Redirecting to dashboard...', 'success');
        setTimeout(() => {
          window.location.href = '/dashboard.html';
        }, 450);
      } catch (err) {
        formErr.textContent = err.message || 'Invalid email or password.';
        btn.disabled = false;
        btn.textContent = 'Sign In to Dashboard';
      }
    });
  }

  // Register Form
  const registerForm = document.getElementById('register-form');
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fullName = document.getElementById('fullName').value.trim();
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      const confirmPassword = document.getElementById('confirmPassword').value;

      const nameErr = document.getElementById('name-error');
      const emailErr = document.getElementById('email-error');
      const pwErr = document.getElementById('password-error');
      const confirmErr = document.getElementById('confirm-error');
      const formErr = document.getElementById('form-error');
      const btn = document.getElementById('submit-btn');

      [nameErr, emailErr, pwErr, confirmErr, formErr].forEach((el) => (el.textContent = ''));

      if (fullName.length < 2) {
        nameErr.textContent = 'Please enter your full name (min 2 characters).';
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        emailErr.textContent = 'Please enter a valid email address.';
        return;
      }
      if (password.length < 8) {
        pwErr.textContent = 'Password must be at least 8 characters long.';
        return;
      }
      if (password !== confirmPassword) {
        confirmErr.textContent = 'Passwords do not match.';
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Creating account...';
      try {
        const res = await window.API.post('/api/auth/register', { fullName, email, password });
        window.API.setSession(res.token, res.user);
        window.UI.toast('Account created! Provisioning your Remote ID...', 'success');
        setTimeout(() => {
          window.location.href = '/dashboard.html';
        }, 550);
      } catch (err) {
        formErr.textContent = err.message || 'Registration failed.';
        btn.disabled = false;
        btn.textContent = 'Create Account';
      }
    });
  }
});
