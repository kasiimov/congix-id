/* Congix ID — UI strings for Russian, Uzbek and English.
   The language is stored in localStorage; unknown keys fall back to Russian. */

const STRINGS = {
  ru: {
    tagline: 'Congix ID — ключ для всех сервисов Congix',
    learnMore: 'Узнать больше',
    incognito: 'Не входите в аккаунт с чужого компьютера',
    help: 'Справка',
    support: 'Поддержка',
    privacy: 'Конфиденциальность',
    terms: 'Условия',
    back: 'На главную',

    loginTitle: 'Вход в Congix ID',
    loginSub: 'Один аккаунт для всех сервисов Congix',
    email: 'Email',
    emailPlaceholder: 'you@example.com',
    password: 'Пароль',
    forgot: 'Забыли пароль?',
    signIn: 'Войти',
    noAccount: 'Нет аккаунта?',
    createId: 'Создать ID',
    orVia: 'или через',
    socialUnavailable: '{provider} пока не подключён',
    socialSetup: 'Соцвход включится, когда администратор добавит ключи провайдеров.',
    socialError: 'Не удалось войти через провайдера. Попробуйте email и пароль.',

    registerTitle: 'Создайте Congix ID',
    registerSub: 'Один профиль для всех сервисов Congix',
    name: 'Имя',
    namePlaceholder: 'Как к вам обращаться',
    passwordHint: 'Минимум 8 символов; чем длиннее, тем лучше.',
    createAccount: 'Создать аккаунт',
    haveAccount: 'Уже есть аккаунт?',
    signInLink: 'Войти',

    twoFaTitle: 'Подтвердите вход',
    twoFaSub: 'Введите код из приложения-аутентификатора.',
    codeLabel: 'Код подтверждения',
    codePlaceholder: '000000',
    useRecovery: 'Резервный код',
    useApp: 'Код из приложения',
    codeHint: 'Код обновляется каждые 30 секунд',
    confirm: 'Подтвердить',
    otherAccount: 'Войти другим аккаунтом',

    resetRequestTitle: 'Сброс пароля',
    resetRequestSub: 'Пришлём ссылку для смены пароля. Она живёт 30 минут и отзывает все сессии.',
    sendLink: 'Отправить ссылку',
    resetSent: 'Если адрес существует, письмо отправлено.',
    newPasswordTitle: 'Новый пароль',
    newPasswordSub: 'Придумайте пароль, который вы ещё не использовали.',
    newPassword: 'Новый пароль',
    repeatPassword: 'Повторите пароль',
    savePassword: 'Сохранить пароль',
    resetDoneTitle: 'Пароль обновлён',
    resetDoneText: 'Все сессии завершены. Войдите с новым паролем.',

    verifyTitle: 'Подтверждение почты',
    verifyChecking: 'Проверяем ссылку из письма…',
    verifiedTitle: 'Почта подтверждена',
    verifiedText: 'Адрес привязан к аккаунту. Теперь на него можно получать ссылки восстановления.',
    goAccount: 'Перейти в аккаунт',
    linkFailed: 'Ссылка не сработала',
    tokenMissing: 'В ссылке нет токена. Откройте письмо ещё раз.',
    backToLogin: 'Вернуться ко входу',

    errName: 'Введите имя.',
    errEmail: 'Введите корректный email.',
    errPasswordRequired: 'Введите пароль.',
    errPasswordShort: 'Пароль должен быть не короче 8 символов.',
    errPasswordLong: 'Пароль слишком длинный (максимум 72 байта).',
    errCode: 'Введите код.',
    errMismatch: 'Пароли не совпадают.',
    errInvalidCredentials: 'Неверный email или пароль.',
    errEmailRegistered: 'Этот email уже зарегистрирован.',
    errBlocked: 'Аккаунт заблокирован.',
    errRateLimited: 'Слишком много попыток. Подождите немного и повторите.',
    errGeneric: 'Не удалось выполнить запрос. Попробуйте ещё раз.',
    socialProvider: 'Провайдер входа недоступен. Попробуйте email и пароль.',
    socialExpired: 'Запрос входа устарел. Попробуйте ещё раз.',
    socialNoEmail: 'Провайдер не вернул email.',
    socialUnverified: 'Почта у провайдера не подтверждена.',
    socialBlocked: 'Аккаунт заблокирован.',

    helpTitle: 'Справка',
    helpIntro: 'Congix ID — единый аккаунт для сервисов Congix. Ниже — короткие ответы на частые вопросы.',
    supportTitle: 'Поддержка',
    supportIntro: 'Поможем с входом, доступом и безопасностью аккаунта.',
    supportEmail: 'Почта поддержки',
    privacyTitle: 'Конфиденциальность',
    privacyIntro: 'Коротко о том, какие данные хранит Congix ID и зачем.',
    termsTitle: 'Условия использования',
    termsIntro: 'Простые правила использования Congix ID.',
  },

  uz: {
    tagline: 'Congix ID — barcha Congix xizmatlari uchun kalit',
    learnMore: 'Batafsil',
    incognito: 'Begona kompyuterda akkauntga kirmang',
    help: 'Yordam',
    support: 'Qo‘llab-quvvatlash',
    privacy: 'Maxfiylik',
    terms: 'Shartlar',
    back: 'Bosh sahifa',

    loginTitle: 'Congix ID ga kirish',
    loginSub: 'Barcha Congix xizmatlari uchun yagona akkaunt',
    email: 'Email',
    emailPlaceholder: 'you@example.com',
    password: 'Parol',
    forgot: 'Parolni unutdingizmi?',
    signIn: 'Kirish',
    noAccount: 'Akkauntingiz yo‘qmi?',
    createId: 'ID yaratish',
    orVia: 'yoki orqali',
    socialUnavailable: '{provider} hali ulanmagan',
    socialSetup: 'Ijtimoiy kirish administrator provayder kalitlarini qo‘shgach yoqiladi.',
    socialError: 'Provayder orqali kirib bo‘lmadi. Email va parolni sinab ko‘ring.',

    registerTitle: 'Congix ID yarating',
    registerSub: 'Barcha Congix xizmatlari uchun yagona profil',
    name: 'Ism',
    namePlaceholder: 'Sizga qanday murojaat qilaylik',
    passwordHint: 'Kamida 8 ta belgi; qancha uzun bo‘lsa, shuncha yaxshi.',
    createAccount: 'Akkaunt yaratish',
    haveAccount: 'Akkauntingiz bormi?',
    signInLink: 'Kirish',

    twoFaTitle: 'Kirishni tasdiqlang',
    twoFaSub: 'Autentifikator ilovasidagi kodni kiriting.',
    codeLabel: 'Tasdiqlash kodi',
    codePlaceholder: '000000',
    useRecovery: 'Zaxira kod',
    useApp: 'Ilovadagi kod',
    codeHint: 'Kod har 30 soniyada yangilanadi',
    confirm: 'Tasdiqlash',
    otherAccount: 'Boshqa akkaunt bilan kirish',

    resetRequestTitle: 'Parolni tiklash',
    resetRequestSub: 'Parolni almashtirish havolasini yuboramiz. U 30 daqiqa amal qiladi va barcha sessiyalarni yopadi.',
    sendLink: 'Havolani yuborish',
    resetSent: 'Agar bunday manzil mavjud bo‘lsa, xat yuborildi.',
    newPasswordTitle: 'Yangi parol',
    newPasswordSub: 'Hali ishlatmagan parolni o‘ylab toping.',
    newPassword: 'Yangi parol',
    repeatPassword: 'Parolni takrorlang',
    savePassword: 'Parolni saqlash',
    resetDoneTitle: 'Parol yangilandi',
    resetDoneText: 'Barcha sessiyalar tugatildi. Yangi parol bilan kiring.',

    verifyTitle: 'Pochtani tasdiqlash',
    verifyChecking: 'Xatdagi havolani tekshiryapmiz…',
    verifiedTitle: 'Pochta tasdiqlandi',
    verifiedText: 'Manzil akkauntga bog‘landi. Endi unga tiklash havolalarini olish mumkin.',
    goAccount: 'Akkauntga o‘tish',
    linkFailed: 'Havola ishlamadi',
    tokenMissing: 'Havolada token yo‘q. Xatni yana bir marta oching.',
    backToLogin: 'Kirish sahifasiga qaytish',

    errName: 'Ismingizni kiriting.',
    errEmail: 'To‘g‘ri email kiriting.',
    errPasswordRequired: 'Parolni kiriting.',
    errPasswordShort: 'Parol kamida 8 ta belgidan iborat bo‘lishi kerak.',
    errPasswordLong: 'Parol juda uzun (ko‘pi bilan 72 bayt).',
    errCode: 'Kodni kiriting.',
    errMismatch: 'Parollar mos emas.',
    errInvalidCredentials: 'Email yoki parol noto‘g‘ri.',
    errEmailRegistered: 'Bu email allaqachon ro‘yxatdan o‘tgan.',
    errBlocked: 'Akkaunt bloklangan.',
    errRateLimited: 'Juda ko‘p urinish. Biroz kutib, qayta urinib ko‘ring.',
    errGeneric: 'So‘rovni bajarib bo‘lmadi. Qayta urinib ko‘ring.',
    socialProvider: 'Kirish provayderi mavjud emas. Email va parolni sinang.',
    socialExpired: 'Kirish so‘rovi eskirgan. Qayta urinib ko‘ring.',
    socialNoEmail: 'Provayder email qaytarmadi.',
    socialUnverified: 'Provayderdagi pochta tasdiqlanmagan.',
    socialBlocked: 'Akkaunt bloklangan.',

    helpTitle: 'Yordam',
    helpIntro: 'Congix ID — Congix xizmatlari uchun yagona akkaunt. Quyida ko‘p so‘raladigan savollarga qisqa javoblar.',
    supportTitle: 'Qo‘llab-quvvatlash',
    supportIntro: 'Kirish, ruxsat va akkaunt xavfsizligi bo‘yicha yordam beramiz.',
    supportEmail: 'Qo‘llab-quvvatlash pochtasi',
    privacyTitle: 'Maxfiylik',
    privacyIntro: 'Congix ID qanday ma’lumotlarni va nima uchun saqlashi haqida qisqacha.',
    termsTitle: 'Foydalanish shartlari',
    termsIntro: 'Congix ID dan foydalanishning oddiy qoidalari.',
  },

  en: {
    tagline: 'Congix ID — one key for every Congix service',
    learnMore: 'Learn more',
    incognito: "Don't sign in on someone else's computer",
    help: 'Help',
    support: 'Support',
    privacy: 'Privacy',
    terms: 'Terms',
    back: 'Home',

    loginTitle: 'Sign in to Congix ID',
    loginSub: 'One account for every Congix service',
    email: 'Email',
    emailPlaceholder: 'you@example.com',
    password: 'Password',
    forgot: 'Forgot password?',
    signIn: 'Sign in',
    noAccount: 'No account yet?',
    createId: 'Create ID',
    orVia: 'or continue with',
    socialUnavailable: '{provider} is not connected yet',
    socialSetup: 'Social sign-in turns on when an administrator adds provider keys.',
    socialError: 'Could not sign in with that provider. Try email and password.',

    registerTitle: 'Create your Congix ID',
    registerSub: 'One profile for every Congix service',
    name: 'Name',
    namePlaceholder: 'How should we address you',
    passwordHint: 'At least 8 characters; longer is better.',
    createAccount: 'Create account',
    haveAccount: 'Already have an account?',
    signInLink: 'Sign in',

    twoFaTitle: 'Confirm your sign-in',
    twoFaSub: 'Enter the code from your authenticator app.',
    codeLabel: 'Verification code',
    codePlaceholder: '000000',
    useRecovery: 'Recovery code',
    useApp: 'App code',
    codeHint: 'The code refreshes every 30 seconds',
    confirm: 'Confirm',
    otherAccount: 'Use another account',

    resetRequestTitle: 'Reset password',
    resetRequestSub: 'We will email a reset link. It lives for 30 minutes and signs out every session.',
    sendLink: 'Send the link',
    resetSent: 'If that address exists, an email has been sent.',
    newPasswordTitle: 'New password',
    newPasswordSub: 'Choose a password you have not used before.',
    newPassword: 'New password',
    repeatPassword: 'Repeat the password',
    savePassword: 'Save password',
    resetDoneTitle: 'Password updated',
    resetDoneText: 'Every session was signed out. Sign in with the new password.',

    verifyTitle: 'Email verification',
    verifyChecking: 'Checking the link from your email…',
    verifiedTitle: 'Email verified',
    verifiedText: 'The address is attached to your account and can receive recovery links.',
    goAccount: 'Open my account',
    linkFailed: 'That link did not work',
    tokenMissing: 'The link has no token. Open the email again.',
    backToLogin: 'Back to sign in',

    errName: 'Enter your name.',
    errEmail: 'Enter a valid email address.',
    errPasswordRequired: 'Enter your password.',
    errPasswordShort: 'The password must be at least 8 characters long.',
    errPasswordLong: 'The password is too long (72 bytes maximum).',
    errCode: 'Enter the code.',
    errMismatch: 'The passwords do not match.',
    errInvalidCredentials: 'Invalid email or password.',
    errEmailRegistered: 'That email is already registered.',
    errBlocked: 'This account is blocked.',
    errRateLimited: 'Too many attempts. Wait a moment and try again.',
    errGeneric: 'The request failed. Please try again.',
    socialProvider: 'That sign-in provider is unavailable. Try email and password.',
    socialExpired: 'The sign-in request expired. Try again.',
    socialNoEmail: 'The provider did not return an email.',
    socialUnverified: 'That email is not verified at the provider.',
    socialBlocked: 'This account is blocked.',

    helpTitle: 'Help',
    helpIntro: 'Congix ID is the single account for Congix services. Short answers to common questions.',
    supportTitle: 'Support',
    supportIntro: 'We help with signing in, access and account security.',
    supportEmail: 'Support email',
    privacyTitle: 'Privacy',
    privacyIntro: 'A short note on what Congix ID stores and why.',
    termsTitle: 'Terms of use',
    termsIntro: 'Simple rules for using Congix ID.',
  },
};

const INFO = {
  ru: {
    help: [
      { h: 'Вход', p: 'Войдите по email и паролю или через подключённый сервис: Google, GitHub, GitLab, Yandex. Первый вход через сервис создаёт аккаунт с уже подтверждённой почтой.' },
      { h: 'Двухфакторная защита', p: 'Откройте «Безопасность» → «Двухфакторная аутентификация» и подключите TOTP-приложение. Сохраните резервные коды: каждый работает один раз.' },
      { h: 'Сессии и устройства', p: 'В разделе «Сессии» видно все устройства с доступом. Завершение сессии действует сразу, не дожидаясь истечения токена.' },
      { h: 'Восстановление доступа', p: 'Ссылка сброса пароля живёт 30 минут и завершает все сессии. Если письмо не пришло, проверьте «Спам» и запросите новое через минуту.' },
    ],
    support: [
      { h: 'Что написать', p: 'Укажите email аккаунта, что вы пытались сделать и текст ошибки. Не присылайте пароль, коды 2FA и резервные коды.' },
      { h: 'Если вы подозреваете взлом', p: 'Смените пароль, завершите все сессии и включите двухфакторную защиту. Затем напишите нам.' },
      { h: 'Время ответа', p: 'Отвечаем в рабочие дни, обычно в течение одного дня.' },
    ],
    privacy: [
      { h: 'Какие данные', p: 'Email, имя, хеш пароля, настройки 2FA, список сессий (IP и User-Agent) и журнал действий. TOTP-секрет хранится в зашифрованном виде.' },
      { h: 'Зачем', p: 'Чтобы вы могли войти, подтвердить почту, восстановить доступ и видеть, кто пользовался аккаунтом.' },
      { h: 'Сколько храним', p: 'Просроченные сессии, коды и тикеты удаляются автоматически. Журнал аудита нужен для безопасности аккаунта.' },
      { h: 'Ваши права', p: 'Вы можете запросить удаление аккаунта и связанных данных через поддержку.' },
    ],
    terms: [
      { h: 'Аккаунт', p: 'Вы отвечаете за сохранность пароля, устройств и кодов 2FA. Не передавайте доступ другим людям.' },
      { h: 'Допустимое использование', p: 'Запрещены попытки взлома, автоматизированный перебор паролей и использование сервиса для нарушения закона.' },
      { h: 'Доступность', p: 'Сервис может быть недоступен во время работ. О плановых перерывах стараемся предупреждать заранее.' },
      { h: 'Ответственность', p: 'Сервис предоставляется «как есть» в пределах, разрешённых законом.' },
    ],
  },
  uz: {
    help: [
      { h: 'Kirish', p: 'Email va parol yoki ulangan xizmat (Google, GitHub, GitLab, Yandex) orqali kiring. Xizmat orqali birinchi kirish tasdiqlangan pochta bilan akkaunt yaratadi.' },
      { h: 'Ikki bosqichli himoya', p: '«Xavfsizlik» → «Ikki bosqichli autentifikatsiya» bo‘limida TOTP ilovasini ulang. Zaxira kodlarni saqlang: har biri bir marta ishlaydi.' },
      { h: 'Sessiyalar va qurilmalar', p: '«Sessiyalar» bo‘limida ruxsatga ega barcha qurilmalar ko‘rinadi. Sessiyani tugatish darhol kuchga kiradi.' },
      { h: 'Kirishni tiklash', p: 'Parolni tiklash havolasi 30 daqiqa amal qiladi va barcha sessiyalarni yopadi. Xat kelmasa, «Spam»ni tekshirib, bir daqiqadan so‘ng qayta so‘rang.' },
    ],
    support: [
      { h: 'Nima yozish kerak', p: 'Akkaunt emailini, nima qilmoqchi bo‘lganingizni va xato matnini yozing. Parol, 2FA va zaxira kodlarni yubormang.' },
      { h: 'Buzilishdan shubhalansangiz', p: 'Parolni almashtiring, barcha sessiyalarni tugating va ikki bosqichli himoyani yoqing. So‘ng bizga yozing.' },
      { h: 'Javob vaqti', p: 'Ish kunlari javob beramiz, odatda bir kun ichida.' },
    ],
    privacy: [
      { h: 'Qanday ma’lumotlar', p: 'Email, ism, parol xeshi, 2FA sozlamalari, sessiyalar ro‘yxati (IP va User-Agent) va harakatlar jurnali. TOTP siri shifrlangan holda saqlanadi.' },
      { h: 'Nima uchun', p: 'Kirish, pochtani tasdiqlash, kirishni tiklash va akkauntdan kim foydalanganini ko‘rish uchun.' },
      { h: 'Qancha saqlaymiz', p: 'Muddati o‘tgan sessiyalar, kodlar va tiketlar avtomatik o‘chiriladi. Audit jurnali akkaunt xavfsizligi uchun kerak.' },
      { h: 'Sizning huquqlaringiz', p: 'Qo‘llab-quvvatlash orqali akkaunt va ma’lumotlarni o‘chirishni so‘rashingiz mumkin.' },
    ],
    terms: [
      { h: 'Akkaunt', p: 'Parol, qurilmalar va 2FA kodlari uchun siz javobgarsiz. Kirish huquqini boshqalarga bermang.' },
      { h: 'Ruxsat etilgan foydalanish', p: 'Buzish urinishlari, avtomatik parol terish va xizmatdan qonunni buzish uchun foydalanish taqiqlanadi.' },
      { h: 'Mavjudlik', p: 'Texnik ishlar vaqtida xizmat mavjud bo‘lmasligi mumkin. Rejali tanaffuslar haqida oldindan ogohlantirishga harakat qilamiz.' },
      { h: 'Javobgarlik', p: 'Xizmat qonun ruxsat bergan doirada «bor holicha» taqdim etiladi.' },
    ],
  },
  en: {
    help: [
      { h: 'Signing in', p: 'Use your email and password, or a connected provider: Google, GitHub, GitLab, Yandex. The first social sign-in creates an account with a verified email.' },
      { h: 'Two-factor authentication', p: 'Open Security → Two-factor authentication and connect a TOTP app. Save the recovery codes: each works once.' },
      { h: 'Sessions and devices', p: 'The Sessions page lists every device with access. Revoking a session takes effect immediately, without waiting for a token to expire.' },
      { h: 'Account recovery', p: 'A password reset link lives for 30 minutes and signs out every session. If the email does not arrive, check Spam and request another one in a minute.' },
    ],
    support: [
      { h: 'What to include', p: 'Send the account email, what you were trying to do and the exact error. Never send your password, 2FA codes or recovery codes.' },
      { h: 'If you suspect a breach', p: 'Change the password, revoke every session and turn on two-factor authentication. Then write to us.' },
      { h: 'Response time', p: 'We answer on business days, usually within one day.' },
    ],
    privacy: [
      { h: 'What we store', p: 'Email, name, a password hash, 2FA settings, session metadata (IP and User-Agent) and an audit log. The TOTP secret is stored encrypted.' },
      { h: 'Why', p: 'So you can sign in, verify your email, recover access and see who used the account.' },
      { h: 'How long', p: 'Expired sessions, codes and tickets are removed automatically. The audit log exists for account security.' },
      { h: 'Your rights', p: 'You can ask support to delete your account and its data.' },
    ],
    terms: [
      { h: 'Your account', p: 'You are responsible for your password, devices and 2FA codes. Do not share access with other people.' },
      { h: 'Acceptable use', p: 'No break-in attempts, automated password guessing or use of the service to break the law.' },
      { h: 'Availability', p: 'The service may be unavailable during maintenance. We try to announce planned downtime in advance.' },
      { h: 'Liability', p: 'The service is provided “as is” to the extent permitted by law.' },
    ],
  },
};

const LANGUAGES = ['ru', 'uz', 'en'];
const STORAGE_KEY = 'congix.lang';

function detectLanguage() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && LANGUAGES.includes(stored)) return stored;
  } catch {
    /* storage may be unavailable */
  }
  const browser = (navigator.language || 'ru').slice(0, 2).toLowerCase();
  return LANGUAGES.includes(browser) ? browser : 'ru';
}

let lang = detectLanguage();

export function currentLang() {
  return lang;
}

export function setLang(next) {
  if (!LANGUAGES.includes(next)) return;
  lang = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = next;
}

export function t(key, vars = {}) {
  const dict = STRINGS[lang] ?? STRINGS.ru;
  let value = dict[key] ?? STRINGS.ru[key] ?? key;
  for (const [name, replacement] of Object.entries(vars)) {
    value = value.replaceAll(`{${name}}`, String(replacement));
  }
  return value;
}

export function infoSections(kind) {
  const dict = INFO[lang] ?? INFO.ru;
  return dict[kind] ?? [];
}

export function langSwitcher() {
  return `<span class="lang-switch" role="group" aria-label="Language">
    ${LANGUAGES.map(
      (code) =>
        `<button type="button" data-lang="${code}" class="${code === lang ? 'is-active' : ''}">${code.toUpperCase()}</button>`,
    ).join('')}
  </span>`;
}

export function bindLangSwitcher(root, onChange) {
  root.querySelectorAll('[data-lang]').forEach((button) => {
    button.addEventListener('click', () => {
      setLang(button.dataset.lang);
      onChange?.();
    });
  });
}

document.documentElement.lang = lang;
