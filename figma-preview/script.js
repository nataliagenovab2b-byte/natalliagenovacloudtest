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

const storyGrid = document.querySelector('#stories .story-grid');
if (storyGrid && 'ResizeObserver' in window) {
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const header = document.querySelector('.site-header');
  let cards = [], pin, frame;

  // Measure the sticky wrappers, so shrinking their contents never feeds back into the scroll position.
  function paintStack() {
    frame = null;
    const grid = storyGrid.getBoundingClientRect();
    if (grid.top > innerHeight || grid.bottom < 0) return;
    const rects = cards.map(card => card.getBoundingClientRect());
    let depth = 0;
    for (let i = cards.length - 2; i >= 0; i--) {
      const overlap = (rects[i].bottom - rects[i + 1].top) / rects[i].height;
      depth = Math.min(3, depth + Math.max(0, overlap));
      const card = cards[i];
      card.toggleAttribute('data-behind', depth > 0);
      if (depth > 0) card.style.setProperty('--depth', depth.toFixed(3));
    }
  }
  function scheduleStack() {
    if (!frame) frame = requestAnimationFrame(paintStack);
  }
  function sizeStack() {
    cards = [...storyGrid.children].filter(card => card.offsetHeight);
    const enabled = motion.matches && cards.length > 1;
    storyGrid.toggleAttribute('data-stack', enabled);
    if (!enabled) {
      window.removeEventListener('scroll', scheduleStack);
      return;
    }
    const layers = Math.min(cards.length - 1, 3);
    const room = innerHeight - cards[0].offsetHeight;
    const step = Math.max(12, Math.min(36, Math.max(16, innerWidth * .026), (room - header.offsetHeight - 34) / layers));
    const top = header.offsetHeight + 18 + layers * step;
    pin = Math.min(room - 16, Math.max(top, (room + top) / 2));
    storyGrid.style.setProperty('--step', step + 'px');
    storyGrid.style.setProperty('--pin', pin + 'px');
    window.addEventListener('scroll', scheduleStack, { passive: true });
    scheduleStack();
  }
  storyGrid.addEventListener('focusin', event => {
    const card = event.target.closest('article');
    if (!motion.matches || !card?.hasAttribute('data-behind') || !event.target.matches(':focus-visible')) return;
    const index = cards.indexOf(card);
    const stride = card.offsetHeight + parseFloat(getComputedStyle(storyGrid).rowGap);
    window.scrollBy({ top: storyGrid.getBoundingClientRect().top + index * stride - pin, behavior: 'instant' });
  });
  new ResizeObserver(sizeStack).observe(storyGrid);
  window.addEventListener('resize', sizeStack);
  motion.addEventListener('change', sizeStack);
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
  const frames = formatDialog.querySelector('.format-frames');
  const progress = formatDialog.querySelector('.format-progress');
  const caption = formatDialog.querySelector('.format-caption');
  const play = formatDialog.querySelector('.format-play');
  const prev = formatDialog.querySelector('.format-prev');
  const next = formatDialog.querySelector('.format-next');
  const contact = formatDialog.querySelector('.format-dialog-contact');
  const closeButton = formatDialog.querySelector('.format-dialog-close');
  const artwork = {
    consultation: ['mosaic', 'lines', 'bloom'],
    personal: ['bloom', 'palette'],
    family: ['palette', 'mosaic']
  };
  let opener, points, english, current, paused, finished, press;

  function syncPlayback() {
    const stopped = paused || finished;
    formatDialog.classList.toggle('is-paused', stopped || !!press || document.hidden);
    play.setAttribute('aria-label', stopped ? (english ? 'Play' : 'Воспроизвести') : (english ? 'Pause' : 'Пауза'));
  }

  function showSlide(index) {
    if (index >= points.length) return formatDialog.close();
    current = Math.max(0, index);
    finished = false;
    const [heading, description] = points[current];
    const duration = Math.max(8, Math.ceil((heading.length + description.length) / 18));
    formatDialog.style.setProperty('--story-time', duration + 's');
    [...frames.children].forEach((image, i) => {
      image.classList.toggle('is-active', i === current);
      const segment = progress.children[i];
      segment.classList.toggle('is-done', i < current);
      segment.replaceChildren();
    });
    progress.children[current].append(document.createElement('i'));
    caption.querySelector('h3').textContent = heading;
    caption.querySelector('p').textContent = '— ' + description;
    caption.scrollTop = 0;
    next.setAttribute('aria-label', current === points.length - 1
      ? closeButton.getAttribute('aria-label') : (english ? 'Next slide' : 'Следующий слайд'));
    syncPlayback();
  }

  progress.addEventListener('animationend', event => {
    if (!formatDialog.open || event.animationName !== 'format-progress') return;
    if (current < points.length - 1) showSlide(current + 1);
    else {
      // Leave the last point and the WhatsApp link available until dismissed.
      finished = true;
      syncPlayback();
    }
  });
  play.addEventListener('click', () => {
    if (finished) {
      paused = false;
      showSlide(0);
    } else {
      paused = !paused;
      syncPlayback();
    }
  });
  formatDialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      showSlide(current + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (formatDialog.open) syncPlayback();
  });

  // A short press advances, a long press pauses, and a swipe moves either way.
  for (const zone of [prev, next]) {
    zone.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      zone.setPointerCapture(event.pointerId);
      press = { x: event.clientX, time: event.timeStamp };
      syncPlayback();
    });
    zone.addEventListener('pointerup', event => {
      if (!press || !event.isPrimary) return;
      const dx = event.clientX - press.x;
      const elapsed = event.timeStamp - press.time;
      press = null;
      syncPlayback();
      if (Math.abs(dx) > 40) showSlide(current + (dx < 0 ? 1 : -1));
      else if (elapsed < 350) showSlide(current + (zone === prev ? -1 : 1));
    });
    zone.addEventListener('lostpointercapture', () => {
      press = null;
      syncPlayback();
    });
    zone.addEventListener('click', event => {
      if (!event.detail) showSlide(current + (zone === prev ? -1 : 1));
    });
  }

  const cardToggles = [];
  document.querySelectorAll('.format-cta[data-format]').forEach(button => {
    const card = button.closest('.format-card');
    if (card) {
      const heading = card.querySelector('h3');
      const action = card.querySelector('.format-action');
      const toggle = document.createElement('button');
      heading.id = 'format-title-' + button.dataset.format;
      action.id = 'format-action-' + button.dataset.format;
      toggle.type = 'button';
      toggle.className = 'format-toggle';
      toggle.setAttribute('aria-labelledby', heading.id);
      toggle.setAttribute('aria-controls', action.id);
      toggle.setAttribute('aria-expanded', 'false');
      card.insertBefore(toggle, action);
      cardToggles.push(toggle);
      card.addEventListener('click', event => {
        if (!toggle.offsetWidth || button.contains(event.target)) return;
        const expand = toggle.getAttribute('aria-expanded') !== 'true';
        for (const item of cardToggles) {
          item.setAttribute('aria-expanded', String(item === toggle && expand));
        }
      });
    }

    button.addEventListener('click', () => {
      english = document.documentElement.lang === 'en';
      const content = formats[english ? 'en' : 'ru'][button.dataset.format];
      if (!content) return;
      opener = button;
      dialogTitle.textContent = content.title;
      points = content.points;
      const cover = card.querySelector('.format-art img');
      const sources = [cover.currentSrc || cover.src, ...artwork[button.dataset.format].map(name => 'assets/format-' + name + '.jpg')];
      frames.style.setProperty('--cover', 'url("' + sources[0] + '")');
      frames.replaceChildren(...sources.map(src => {
        const image = new Image();
        image.alt = '';
        image.src = src;
        return image;
      }));
      progress.replaceChildren(...points.map(() => document.createElement('span')));
      formatDialog.querySelector('.format-dialog-label').textContent = english ? 'GUIDANCE FORMAT' : 'ФОРМАТ СОПРОВОЖДЕНИЯ';
      contact.textContent = english ? 'Contact Natallia' : 'Связаться с Натальей';
      prev.setAttribute('aria-label', english ? 'Previous slide' : 'Предыдущий слайд');
      closeButton.setAttribute('aria-label', english ? 'Close' : 'Закрыть');
      paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
      showSlide(0);
      formatDialog.showModal();
    });
  });
  closeButton.addEventListener('click', () => formatDialog.close());
  formatDialog.addEventListener('click', event => {
    if (event.target === formatDialog) formatDialog.close();
  });
  formatDialog.addEventListener('close', () => {
    press = null;
    frames.replaceChildren();
    progress.replaceChildren();
    opener?.focus({ preventScroll: true });
  });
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
