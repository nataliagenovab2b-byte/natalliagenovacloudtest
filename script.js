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
