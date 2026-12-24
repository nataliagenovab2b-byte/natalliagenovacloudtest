const toggle = document.querySelector('.menu-toggle');
const mobileNav = document.querySelector('.mobile-nav');
if (toggle && mobileNav) {
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    mobileNav.hidden = !open;
  });
  mobileNav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    mobileNav.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  }));
}

const formatDialog = document.querySelector('.format-dialog');
if (formatDialog) {
  const formats = {
    ru: {
      consultation: {
        title: 'Экспертная консультация',
        points: [
          ['Предварительный анализ документов', 'оценка вашей ситуации с учётом 17-летнего опыта Натальи в немецком здравоохранении и знания внутренних процессов клиник.'],
          ['Личная видеовстреча', 'возможность обсудить свой случай со специалистом, который не просто сотрудничал с клиниками, а самостоятельно создавал медицинский отдел с нуля.'],
          ['Экспертная обратная связь', 'обоснованные варианты обращения к врачам и клиникам с пониманием того, как устроена медицинская помощь в Германии изнутри.'],
          ['Итоговое резюме', 'конкретные рекомендации с объяснением возможных вариантов, их преимуществ и дальнейших шагов.']
        ]
      },
      personal: {
        title: 'Индивидуальное сопровождение',
        points: [
          ['Персональное представительство', 'Наталья взаимодействует с клиниками от вашего имени, используя опыт работы внутри немецкой медицинской системы для защиты ваших интересов.'],
          ['Индивидуальный медицинский маршрут', 'выбор специалистов и клиник на основе реального понимания их возможностей, внутренних процессов и особенностей вашего случая.'],
          ['Решение сложных вопросов', 'переговоры, согласования и нестандартные ситуации берёт на себя специалист с практическим опытом создания и организации медицинского отдела клиники.']
        ]
      },
      family: {
        title: 'Семейное сопровождение',
        points: [
          ['Персональное представительство интересов семьи', 'индивидуальная организация медицинской помощи каждому члену семьи с учётом его потребностей и обстоятельств.'],
          ['Единый доверенный представитель', 'один опытный специалист, который знает историю обращений семьи и представляет её интересы при взаимодействии с немецкими клиниками.'],
          ['Стратегическая координация', 'согласование медицинских маршрутов всей семьи с использованием управленческого опыта Натальи, экономией вашего времени и сохранением конфиденциальности.']
        ]
      }
    },
    en: {
      consultation: {
        title: 'Expert consultation',
        points: [
          ['Preliminary review of your documents', 'an assessment of your situation informed by Natallia’s 17 years of experience in German healthcare and her knowledge of how clinics work internally.'],
          ['Personal video consultation', 'an opportunity to discuss your case with a specialist who did more than work with clinics: she built a clinic’s medical department from the ground up.'],
          ['Expert feedback', 'well-founded options for approaching doctors and clinics, based on first-hand knowledge of how healthcare in Germany works.'],
          ['Written summary', 'specific recommendations explaining the available options, their advantages and the next steps.']
        ]
      },
      personal: {
        title: 'Personal guidance',
        points: [
          ['Personal representation', 'Natallia communicates with clinics on your behalf, drawing on her experience within the German healthcare system to look after your interests.'],
          ['An individual care pathway', 'specialists and clinics selected with a practical understanding of their capabilities, internal processes and the specifics of your case.'],
          ['Handling complex matters', 'negotiations, arrangements and unusual situations are managed by someone with first-hand experience of establishing and running a clinic’s medical department.']
        ]
      },
      family: {
        title: 'Family guidance',
        points: [
          ['Representation for the whole family', 'medical care is arranged individually for each family member, taking their needs and circumstances into account.'],
          ['One trusted point of contact', 'an experienced specialist who knows your family’s medical history and represents your interests when dealing with German clinics.'],
          ['Coordinated planning', 'your family’s care pathways are aligned using Natallia’s management experience, saving you time while protecting your privacy.']
        ]
      }
    }
  };
  const dialogTitle = formatDialog.querySelector('#format-dialog-title');
  const dialogList = formatDialog.querySelector('.format-dialog-list');
  const closeButton = formatDialog.querySelector('.format-dialog-close');
  let opener;

  document.querySelectorAll('.format-cta[data-format]').forEach(button => {
    button.addEventListener('click', () => {
      const english = document.documentElement.lang === 'en';
      const content = formats[english ? 'en' : 'ru'][button.dataset.format];
      if (!content) return;
      opener = button;
      dialogTitle.textContent = content.title;
      dialogList.replaceChildren(...content.points.map(([heading, description]) => {
        const item = document.createElement('li');
        const strong = document.createElement('strong');
        strong.textContent = heading;
        item.append(strong, document.createTextNode(` — ${description}`));
        return item;
      }));
      formatDialog.querySelector('.format-dialog-label').textContent = english ? 'GUIDANCE FORMAT' : 'ФОРМАТ СОПРОВОЖДЕНИЯ';
      formatDialog.querySelector('.format-dialog-contact').textContent = english ? 'Contact Natallia' : 'Связаться с Натальей';
      closeButton.setAttribute('aria-label', english ? 'Close' : 'Закрыть');
      formatDialog.showModal();
      closeButton.focus();
    });
  });
  closeButton.addEventListener('click', () => formatDialog.close());
  formatDialog.addEventListener('click', event => {
    if (event.target === formatDialog) formatDialog.close();
  });
  formatDialog.addEventListener('close', () => opener?.focus());
}

// The outgoing page paints the ink. Only the matching destination in this tab clears it.
(() => {
  if (window !== window.top || new URLSearchParams(location.search).has('cms-editor')) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const key = 'ng:ink-transition';
  const duration = 850;
  const color = getComputedStyle(document.documentElement).getPropertyValue('--footer').trim() || '#29372e';
  const root = new URL('.', document.currentScript.src);
  // Cloudflare Pages redirects .html links to extensionless URLs.
  const path = url => url.pathname.replace(/\.html$/, '').replace(/\/index$/, '/').replace(/\/$/, '');
  const destination = url => path(url) + url.search;
  let canvas, frame, timeout;

  function reset() {
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    canvas?.remove();
    canvas = null;
  }
  window.addEventListener('pagehide', reset);

  function animate(entering, x, y, done) {
    const layer = document.createElement('canvas');
    const ctx = layer.getContext('2d');
    if (!ctx) return done();
    canvas = layer;
    const w = innerWidth, h = innerHeight;
    const scale = Math.min(2, devicePixelRatio || 1);
    layer.width = Math.round(w * scale);
    layer.height = Math.round(h * scale);
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:10000;pointer-events:auto';
    document.body.append(layer);
    ctx.scale(scale, scale);
    ctx.fillStyle = color;

    const tau = Math.PI * 2;
    const full = 1.35 * Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
    const waves = Array.from({ length: 6 }, (_, i) => ({
      frequency: 3 + 2 * i + Math.floor(Math.random() * 3),
      phase: Math.random() * tau, speed: (Math.random() - .5) * 3, strength: .066 / (i + 1)
    }));
    function blot(cx, cy, radius, time) {
      ctx.beginPath();
      for (let i = 0; i < 120; i++) {
        const angle = tau * i / 120;
        let edge = 1;
        for (const wave of waves) {
          edge += wave.strength * Math.sin(angle * wave.frequency + wave.phase + time * wave.speed);
        }
        ctx.lineTo(cx + Math.cos(angle) * radius * edge, cy + Math.sin(angle) * radius * edge);
      }
      ctx.fill();
    }
    const drops = Array.from({ length: entering ? 0 : 7 }, () => {
      const angle = Math.random() * tau;
      const distance = (.25 + Math.random() * .45) * full * .6;
      return { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance,
        radius: (.02 + Math.random() * .035) * full, angle };
    });
    const start = performance.now();
    const paint = now => {
      const t = Math.min(1, Math.max(0, now - start) / (entering ? duration * 1.1 : duration));
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, w, h);
      if (entering) {
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'destination-out';
        const ease = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        blot(x, y, full * ease, t * 2);
      } else {
        blot(x, y, full * t ** 2.2, t * 2);
        for (const drop of drops) {
          blot(drop.x, drop.y, drop.radius * Math.min(1, t * 2.2) * (.4 + t), t * 3 + drop.angle);
        }
      }
      if (t < 1) frame = requestAnimationFrame(paint);
      else done();
    };
    paint(start);
  }

  let pending;
  try {
    const saved = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    pending = JSON.parse(saved);
  } catch { return; } // Keep native navigation if tab storage is disabled.
  if (!motion.matches && pending?.url === destination(location) && pending.expires > Date.now()) {
    animate(true, innerWidth / 2, innerHeight / 2, reset);
  }

  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || motion.matches || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || !url.pathname.startsWith(root.pathname)) return;
    const route = url.pathname.slice(root.pathname.length).replace(/\.html$/, '').replace(/\/$/, '');
    if (!/^(?:index|stories|story|article|blog(?:\/[\w-]+)?|b2b|privacy|impressum)?$/.test(route)) return;
    if (destination(url) === destination(location) || link.matches('.lang-switch')) return;
    event.preventDefault();
    if (canvas) return;
    const x = event.detail ? event.clientX : innerWidth / 2;
    const y = event.detail ? event.clientY : innerHeight / 2;
    animate(false, x, y, () => {
      try {
        sessionStorage.setItem(key, JSON.stringify({ url: destination(url), expires: Date.now() + 10000 }));
      } catch { /* Navigation still works without the reveal. */ }
      timeout = setTimeout(reset, 5000);
      location.assign(url.href);
    });
  });
})();
