import type { zh } from './zh'

export const he = {
  aiAssistant: 'עוזר AI',
  cardChecking: 'בודק…',
  cardNotInstalled: 'לא מותקן',
  cardSignedOut: 'לא מחובר לחשבון',
  cardSigningIn: 'מתבצעת כניסה…',
  cardReady: 'מחובר',
  cardReadyPlan: 'מחובר · {plan}',
  cardMetered: 'בוצעה כניסה, אך לא באמצעות מינוי',
  cardMeteredAccepted: 'בשימוש · חיוב לפי שימוש',
  cardError: 'לא ניתן היה לבדוק את החיבור',
  cardErrNeedsUpdate: 'התוכנה {provider} במחשב הזה ישנה מדי. עדכנו אותה ואז בדקו שוב.',
  cardErrNeedsUpdateVersion:
    'התוכנה {provider} במחשב הזה ({version}) ישנה מדי; נדרשת גרסה {minimum} ומעלה. הריצו {command} בטרמינל ואז בדקו שוב.',
  cardErrNeedsUpdatePath: 'הקובץ שהאפליקציה הזו מריצה:',
  cardErrNeedsUpdateWindows:
    'עדכון {provider} בתוך WSL (Ubuntu) או בתיקייה אחרת לא משנה את הקובץ הזה. הריצו {command} ב-Windows PowerShell.',
  claudeDesktopNote:
    'אפליקציית Claude לשולחן העבודה אינה Claude Code, שהאפליקציה הזו מפעילה. Claude Code היא תוכנה נפרדת שמשתמשים בה בטרמינל, ולכן התקנה או עדכון של אפליקציית שולחן העבודה לא משנים אותה.',
  cardErrTimeout: 'התוכנה {provider} לא ענתה בזמן. בדקו שוב בעוד רגע.',
  cardErrFailed: 'משהו השתבש במהלך הבדיקה של {provider}. בדקו שוב.',
  actionInstall: 'התקנה',
  actionLogin: 'כניסה',
  actionLoginWindow: 'הדפדפן לא נפתח?',
  actionLoginWithCode: 'הדפדפן הציג קוד?',
  actionLoginBrowser: 'התחברות בדפדפן',
  actionRecheck: 'בדיקה חוזרת',
  actionAcceptMetered: 'להשתמש בכל זאת',
  actionInstallHelp: 'מדריך ההתקנה הרשמי',
  actionOpenSettings: 'פתיחת ההגדרות',
  actionDismiss: 'סגירה',
  actionSwitchAccount: 'כניסה עם חשבון אחר',
  actionLogout: 'יציאה מהחשבון',
  installNote: 'פקודת ההתקנה הרשמית של {vendor} תופעל בחלון מסוף חדש.',
  loginNote: 'דף הכניסה שייפתח הוא של {vendor}.',
  signingInBrowserNote:
    'היכנסו לחשבון {vendor} שלכם בדפדפן שנפתח ואשרו את הגישה. החיבור יתבצע מעצמו כשתסיימו.',
  signingInWindowNote:
    'פעלו לפי ההנחיות בראש חלון הכניסה שנפתח זה עתה. היכנסו בדף הכניסה החדש של {vendor} שנפתח בדפדפן: אז החלון ייסגר מעצמו והחיבור יושלם. דף הכניסה שהיה פתוח קודם כבר לא עובד; סגרו אותו.',
  meteredWarning: 'זה אינו מינוי: החיוב הוא לפי השימוש בפועל.',
  meteredMeaning:
    'הכניסה הזו משתמשת במפתח API או בחשבון בתשלום לפי שימוש, או שלא ניתן היה לאמת את סוגה. בחירה ב"להשתמש בכל זאת" מאפשרת לבינה המלאכותית לפעול דרך החיבור הזה, וכל בקשה תחויב בחשבון הזה.',
  connectTitle: 'חברו בינה מלאכותית כדי להתחיל',
  connectBody:
    'הבינה המלאכותית פועלת עם מינוי Claude, ChatGPT או Google Antigravity שכבר יש לכם. אין צורך במפתח API.',
  connectProviderTitle: 'החיבור {provider} אינו זמין לשימוש כרגע',
  connectRequestHeld: 'הבקשה תישלח ברגע שהחיבור יפעל. אם תשנו את הטקסט, היא לא תישלח אוטומטית.',
  connectKeyBody:
    'ההגדרה של {provider} עדיין לא הושלמה. השלימו אותה בהגדרות או בחרו בינה מלאכותית אחרת.',
  errNotConnected:
    'אין בינה מלאכותית מחוברת. חברו תחילה מינוי Claude, ChatGPT, Codex או Antigravity, או בינה מלאכותית חינמית.',
  errNotInstalled: 'התוכנה {provider} לא נמצאה במחשב הזה.',
  errSignedOut: 'תוקף הכניסה אל {provider} פג. היכנסו שוב כדי להמשיך.',
  errRateLimit: 'מכסת המינוי של {provider} נוצלה במלואה.',
  errRateLimitReset: 'מכסת המינוי של {provider} נוצלה במלואה. היא תתאפס ב-{time}.',
  errChatGptAppLimit:
    'האפליקציה הזו ניצלה את השימוש ב-ChatGPT שעומד לרשותה. ייתכן שזו המגבלה של כל התוכנית או מגבלה שהוגדרה לאפליקציה הזו. בדקו ב-ChatGPT תחת הגדרות ← שימוש.',
  errUnsafeTools:
    'התוכנה {provider} הופעלה כשהכלים שלה עצמה פעילים, ולכן ההרצה נעצרה מטעמי בטיחות.',
  errMeteredNotAccepted:
    'החיבור {provider} מחויב לפי שימוש ועדיין לא אישרתם אותו. כדי להשתמש בו, בחרו "להשתמש בכל זאת" בהגדרות החיבור.',
  errNeedsUpdate: 'התוכנה {provider} ישנה מדי עבור התכונה הזו. עדכנו אותה ונסו שוב.',
  errHeadlessLimit: 'הושגה המכסה השעתית של בקשות אוטומטיות.',
  errHeadlessLimitReset:
    'הושגה המכסה השעתית של בקשות אוטומטיות. אפשר יהיה לשלוח בקשות שוב ב-{time}.',
  connectFreeHint: 'אין לכם מינוי? אפשר לחבר בינה מלאכותית בחינם בהגדרות תוך כדקה.',
  actionConnectFree: 'חיבור באמצעות מפתח API',
  errFreeLimit: 'המכסה החינמית להיום נוצלה. נסו שוב מחר, או בחרו בינה מלאכותית אחרת בהגדרות.',
  errFreeLimitReset: 'המכסה החינמית להיום נוצלה. אפשר יהיה להשתמש בה שוב ב-{time}.',
  errFreeTierModel:
    'למודל הזה אין שכבה חינמית, ולכן מפתח חינמי לא יכול להשתמש בו. בחרו מודל שנכלל בשכבה החינמית (למשל מודל Flash), או הפעילו חיוב במסוף של הספק.',
  continueWith: 'המשך עם {provider}',
  continueMeteredNote: 'החיבור {provider} אינו מינוי: המשך העבודה יחויב לפי שימוש.',
  usageLine: 'נוצלו {percent}% · איפוס ב-{time}',
  usageWindowFiveHour: 'מכסה ל-5 שעות',
  usageWindowSevenDay: 'מכסה ל-7 ימים',
  noticeTitle: 'לפני השימוש בבינה המלאכותית עם המינוי שלכם',
  noticeSend:
    'תוכן המסמך והשיחה נשלחים אל Anthropic, OpenAI או Google באמצעות החשבון האישי שלכם. כל בקשה כוללת גם את השם, הכותרת והתיאור של כל מיומנות שמוגדרת "ה-AI מחליט"; גם המיומנויות שבשימוש וקובצי המיומנויות שהבינה המלאכותית קוראת נשלחים יחד איתם.',
  noticeTraining:
    'השאלה אם התוכן הזה ישמש לאימון בינה מלאכותית נקבעת בהגדרות החשבון שלכם באותה חברה.',
  noticeCodexHistory:
    'האפליקציה מכבה את שמירת היסטוריית השיחות ב-Codex, אך ייתכן ש-Codex עדיין ישמור יומני אבחון משלו במחשב הזה.',
  noticePdfWholeDocument:
    'בעורך ה-PDF, קריאת עמודים בעזרת AI ותרגום מסמכים עשויים לשלוח תמונות של העמודים ואת כל הטקסט של המסמך.',
  noticeAck: 'הבנתי',
  codexNotice: 'שימוש במינוי Codex בתוך אפליקציה אינו שיטה ש-OpenAI ממליצה עליה באופן רשמי.',
  truncatedNotice: 'הקלט היה ארוך מדי, ולכן חלק ממנו נחתך לפני השליחה.',
  pickerAuto: 'אוטומטי',
  pickerAutoUsing: 'אוטומטי · {provider}',
  pickerAutoUsingModel: 'אוטומטי · {provider} · {model}',
  pickerDefaultModel: 'מודל ברירת מחדל',
  pickerDefaultModelNamed: 'מודל ברירת מחדל · {model}',
  pickerSubscription: 'מינוי',
  pickerPaid: 'בתשלום',
  pickerPaidTitle: 'חיוב לפי שימוש, לא כלול במינוי',
  pickerNotConnected: 'חיבור בינה מלאכותית',
  guideQuestion: 'באיזו בינה מלאכותית אתם כבר משתמשים?',
  guidePathClaudeTitle: 'יש לי מינוי Claude בתשלום',
  guidePathClaudeBody: 'נדרשת תוכנית Pro או Max. אי אפשר להתחבר עם חשבון Claude חינמי.',
  guidePathCodexTitle: 'יש לי ChatGPT',
  guidePathCodexBody:
    'נכנסים לתוכנת Codex של OpenAI עם חשבון ChatGPT. בתוכנית החינמית אפשר להשתמש רק מעט.',
  guidePathFreeTitle: 'עדיין אין לי',
  guidePathFreeBody:
    'אפשר לחבר בינה מלאכותית בחינם תוך כדקה. בזמן השימוש בחינם, התוכן שתשלחו עשוי לשמש לשיפור הבינה המלאכותית של אותה חברה.',
  guideBack: 'בחירת דרך אחרת',
  guideBadgeReady: 'מחובר',
  guideBadgeInstalled: 'מותקן',
  guideBadgeCheck: 'דורש בדיקה',
  guideStepsLabel: 'שלבי החיבור',
  stepInstall: 'התקנת התוכנה',
  stepLogin: 'כניסה',
  stepReady: 'החיבור הושלם',
  installReturnNote:
    'בזמן ההורדה ייתכן שהחלון לא יציג דבר במשך כמה דקות. השאירו אותו פתוח. כשההתקנה תסתיים, חזרו לכאן. האפליקציה תבדוק שוב מעצמה.',
  loginHowNote:
    'בלחיצה ייפתח דפדפן. היכנסו עם חשבון {vendor} שלכם ולחצו על אישור, והחיבור יושלם מעצמו.',
  signingInStalledNote:
    'אם דף הכניסה לא נפתח בדפדפן, פתחו את חלון הכניסה בכפתור שלמטה. אם אתם עדיין באמצע הכניסה בדפדפן, אל תלחצו עליו וסיימו שם: הכפתור עוצר את הכניסה הזו ומתחיל מחדש.',
  actionLoginWindowOpen: 'פתיחת חלון הכניסה',
  loginUnfinishedNote:
    'ההתחברות לא הושלמה. אם הדפדפן מציג קוד, יש להדביק אותו בחלון ההתחברות: פתחו את החלון והתחברו שם שוב. קוד שהוצג קודם אינו תקף עוד.',
  loginWindowTitle: 'כניסה אל {provider}',
  loginWindowIntro:
    'זהו חלון הכניסה של התוכנה {provider}. הטקסט באנגלית שמופיע למטה מגיע מהתוכנה {provider}.',
  loginWindowStepBrowser:
    'כשדף הכניסה של {vendor} נפתח בדפדפן, היכנסו ואשרו את הגישה. לאחר מכן החלון הזה ייסגר מעצמו.',
  loginWindowStepAddress:
    'אם הדפדפן לא נפתח, סמנו בגרירת העכבר את הכתובת שלמטה שמתחילה ב-https://, ואז לחצו על לחצן העכבר הימני כדי להעתיק אותה. הדביקו אותה בשורת הכתובת של הדפדפן כדי לפתוח את דף הכניסה.',
  loginWindowStepCode:
    'אם אחרי הכניסה הדפדפן מציג קוד, העתיקו את הקוד כולו (אם יש כפתור העתקה, השתמשו בו). לחצו פעם אחת על לחצן העכבר הימני בתוך החלון הזה כדי להדביק אותו, ואז הקישו Enter. זה תקין שהקוד המודבק לא מופיע.',
  loginWindowStepInvalid:
    'אם מופיע "Invalid code", הקוד לא הועתק במלואו. השאירו את החלון הזה פתוח, העתיקו שוב את הקוד והדביקו אותו.',
  loginWindowClosing:
    'הכניסה לא הסתיימה. אחרי שקראתם את ההודעות שלמעלה, הקישו Enter כדי לסגור את החלון הזה. כדי לנסות שוב, לחצו שוב על כפתור הכניסה.',
  actionCancelLogin: 'ביטול הכניסה',
  actionUpdate: 'עדכון',
  updateNote: 'בלחיצה, העדכון הרשמי של {vendor} יופעל בחלון חדש. כשהוא יסתיים שם, חזרו לכאן.',
  guideInfoHint:
    'עדיין לא עובד? העתיקו את פרטי החיבור ושלחו אותם למי שעוזר לכם. אין בהם חשבון ולא נתיבי קבצים.',
  actionCopyInfo: 'העתקת פרטים לקבלת עזרה',
  copyInfoDone: 'הועתק',
  actionConnectHelp: 'צפו בכל שלב על המסך (דף בקוריאנית)',
  guidePathChatGptBody:
    'היכנסו עם חשבון ChatGPT והשתמשו בתוכנית שלכם. אין צורך להתקין דבר. בתוכנית החינמית אפשר להשתמש רק מעט.',
  guideUseCodex: 'כבר משתמשים בתוכנת Codex במחשב הזה? התחברות דרך Codex',
  guideUseDirect: 'התחברות ישירה באפליקציה, בלי Codex',
  chatgptLoginNote:
    'דף כניסה של ChatGPT ייפתח בדפדפן. היכנסו ואשרו לאפליקציה הזו להשתמש בתוכנית ה-ChatGPT שלכם; החיבור יושלם מעצמו.',
  chatgptLoginUnfinishedNote:
    'הכניסה לא הושלמה. לחצו שוב כדי להתחיל מחדש. כדי להתחבר צריך לאשר שימוש בתוכנית ה-ChatGPT שלכם.',
  chatgptLoginNoPlanNote:
    'נכנסתם ל-ChatGPT, אבל האפליקציה הזו לא קיבלה הרשאה להשתמש בתוכנית שלכם. לחצו שוב ואשרו שימוש בתוכנית בדף ההרשאה. אם כבר אישרתם, ייתכן ש-OpenAI לא מציעה שימוש כזה לחשבון שלכם (למשל חשבון שמנוהל על ידי חברה או בית ספר) או לתוכנית שלכם. במקרה כזה אפשר להתחבר דרך התוכנה Codex.',
  chatgptLoginDeniedNote:
    'נכנסתם בדפדפן, אבל OpenAI לא קיבלה את החיבור הזה, או שלא ניתן היה לאמת את התשובה שלה. ודאו שהתאריך והשעה במחשב הזה נכונים, ולחצו שוב כדי להתחיל מחדש.',
  chatgptLoginNetworkNote:
    'לא ניתן היה להשלים את הכניסה: לא הייתה גישה ל-OpenAI או שלא נפתח דפדפן. בדקו את החיבור לאינטרנט (כולל רשת ארגונית, VPN או פרוקסי) ולחצו שוב.',
  chatgptLoginWorkspacePolicyNote:
    'חשבון ה-ChatGPT הזה שייך למרחב עבודה שמנוהל על ידי חברה או בית ספר, ו-OpenAI אינה מאפשרת לאפליקציות להשתמש בתוכנית ה-ChatGPT של מרחב עבודה. למנהל מרחב העבודה אין הגדרה שמאפשרת את האפליקציה הזו, ולכן התחברות חוזרת לא תעזור. התחברו עם חשבון ChatGPT אישי (Go, Plus או Pro), או התחברו דרך כרטיס Codex.',
  chatgptLoginNotAllowedNote:
    'לא אישרתם לאפליקציה הזו להשתמש בתוכנית ה-ChatGPT שלכם, או שהדפדפן חזר מהכניסה עם כישלון. לחצו שוב, היכנסו ואשרו בדף ההרשאה.',
  chatgptSigningInNote:
    'היכנסו עם חשבון ChatGPT בדפדפן שנפתח ואשרו לאפליקציה הזו להשתמש בתוכנית שלכם. החיבור יושלם מעצמו.',
  chatgptPlanNote:
    'הבינה המלאכותית באפליקציה הזו פועלת במסגרת תוכנית ה-ChatGPT שלכם. ניתוק החיבור חל רק על האפליקציה הזו; תוכנות אחרות במחשב הזה יישארו מחוברות.',
  actionContinueWithChatGpt: 'המשך עם ChatGPT',
  actionManageUsage: 'ניהול השימוש',
  browserPageDoneTitle: 'מסתיים באפליקציה',
  browserPageDoneBody:
    'סגרו את הכרטיסייה הזו וחזרו לאפליקציה. האפליקציה תשלים את החיבור ותציג לכם את התוצאה.',
  browserPageFailedTitle: 'החיבור לא הושלם',
  browserPageFailedBody: 'חזרו לאפליקציה ונסו שוב.',
  cardOff: 'כבוי באפליקציה הזו',
  offNote:
    'האפליקציה לא מפעילה את התוכנה {provider} ולא בודקת את מצבה. ההתחברות ל-{provider} במחשב הזה והשימוש בה בטרמינל נשארים כפי שהם.',
  offElsewhereNote: 'אפשר להשתמש בו שוב בהגדרות → AI.',
  offSwitchNote:
    '"לא להשתמש באפליקציה הזו" משאיר את ההתחברות ל-{provider} במחשב הזה ועוצר רק את האפליקציה. יציאה מהחשבון חלה על המחשב כולו.',
  actionTurnOff: 'לא להשתמש באפליקציה הזו',
  actionTurnOn: 'להשתמש שוב',
  connectOffTitle: '{provider} כבוי באפליקציה הזו',
  connectOffBody: 'יש ללחוץ על "להשתמש שוב" בכרטיס {provider} בהגדרות → AI, או לבחור AI אחר.',
  errOffInApp:
    '{provider} כבוי באפליקציה הזו, ולכן שום דבר לא הופעל. אפשר להשתמש בו שוב בהגדרות → AI.',
  guideBadgeOff: 'כבוי',
  guidePathAntigravityTitle: 'יש לי Google Antigravity',
  guidePathAntigravityBody:
    'התחבר לתוכנת Antigravity של Google עם חשבון Google שלך כדי להשתמש בתוכנית Google AI שלך.',
  antigravityCardNote:
    'פועל בחלונית ה-AI ובמצב הסוכן באמצעות פרוטוקול ACP הרשמי של Antigravity CLI. לפי תנאי Google, עובדים וקבלנים של Google עשויים לצפות בתוכן שמועבר, והוא עשוי לשמש לשיפור מוצרי Google, לכן אין לשלוח חומר חסוי. השימוש לצורכי שיפור נקבע בהגדרות Antigravity. לבני 18 ומעלה בלבד. בהפעלה מהאפליקציה הזו לא מנוצלים קרדיטים של AI לאחר הגעה למגבלת התוכנית.',
  copilotCardNote:
    'החיבור הזה נמצא בניסיון. האפשרות „אוטומטי” אינה בוחרת בו, לכן יש לבחור בו ידנית כדי להשתמש בו. הוא פועל בחלונית ה‑AI בלבד. כל בקשה צורכת מזיכויי ה‑AI של תוכנית Copilot שלך, ותוכנית חינמית עלולה להגיע למגבלה במהירות. בתוכניות אישיות, התוכן המועבר עשוי לשמש לאימון מודלים אלא אם מכבים זאת בהגדרות GitHub, ולכן אין לשלוח חומר סודי. אם יש חיבור פעיל ב‑GitHub CLI, נעשה בו שימוש. מסמכי Google Drive אינם נשלחים בחיבור הזה.',
  errChatOnly: 'החיבור של {provider} פועל רק בצ׳אט ה-AI. למשימה הזו יש לבחור AI אחר בהגדרות → AI.',
  freeSolarDesc:
    'עד 100 שיחות בחינם ביום, בלי התחברות ובלי מפתח API. משימה ארוכה עשויה להיחשב כמה שיחות. משמש רק כשהוא מופעל, ואף AI אחר לא עובר אליו מעצמו.',
  freeSolarTurnOn: 'הפעלה',
  freeSolarTurnOff: 'כיבוי',
  freeSolarOn: 'מופעל',
  freeSolarOff: 'כבוי',
  freeSolarStarting: 'מתחיל…',
  freeSolarQuota: 'שיחות בחינם שנותרו היום: {remaining}/{limit} (מתאפס בחצות לפי שעון קוריאה)',
  freeSolarPrivacy:
    'כשהוא מופעל, השיחה ואסימון השימוש החינמי של התקנה זו נשלחים לשירות Solar Free. השירות קובע מדינה ורשת לפי כתובת החיבור. בלי ההסכמה האופציונלית, השיחות אינן נשמרות.',
  errSolarDaily: 'השיחות בחינם להיום נגמרו. הן מתאפסות בחצות לפי שעון קוריאה.',
  errSolarDailyReset: 'השיחות בחינם להיום נגמרו. אפשר להשתמש שוב החל מ-{time}.',
  errSolarNetworkDaily:
    'השימוש החינמי של הרשת הזו להיום נגמר. השתמשו ברשת אחרת או נסו שוב אחרי חצות לפי שעון קוריאה.',
  errSolarMonth: 'מכסת Solar Free לחודש זה נגמרה. אפשר להשתמש שוב בחודש הבא.',
  errSolarShared:
    'השימוש החינמי מוגבל ברשת הזו כי היום נעשה שימוש מכמה רשתות. ברשתות שכבר השתמשתם בהן היום הוא ממשיך לעבוד.',
  errSolarTooNew: 'השימוש החינמי מוגבל לזמן מה. נסו שוב בעוד כמה שעות.',
  errSolarRevoked: 'הרשאת השימוש החינמי בוטלה. הפעילו שוב את Solar Free בהגדרות ← AI.',
  errSolarRegion: 'כרגע אי אפשר להתחיל להשתמש ב-Solar Free מחוץ לקוריאה. נסו שוב מאוחר יותר.',
  errSolarNetwork: 'אי אפשר להשתמש ב-Solar Free ברשת הזו (ענן או אירוח).',
  errSolarInstallLimit: 'יותר מדי התקנות ברשת הזו התחילו שימוש חינמי. נסו שוב מחר.',
  errSolarPaused: 'Solar Free מושהה. הבדיקה תחזור בהפעלה הבאה של האפליקציה.',
  errSolarInstallsPaused: 'כרגע אי אפשר להפעיל את Solar Free. נסו שוב מאוחר יותר.',
  errSolarTooLarge: 'התוכן ארוך מדי. קצרו את השיחה ונסו שוב.',
  errSolarRejected: 'לא ניתן היה לעבד את הבקשה. קצרו את התוכן או הסירו תמונות ונסו שוב.',
  errSolarFailed: 'לא ניתן היה לעבד את הבקשה.',
  errSolarUnavailable: 'אירעה שגיאה זמנית. נסו שוב בעוד רגע.',
  errSolarUnreachable: 'לא ניתן היה להתחבר ל-Solar Free. בדקו את החיבור לאינטרנט.',
  errSolarOffTopic:
    'Solar Free מיועד רק לעבודה על מסמכים באפליקציה הזו. אם הבקשה הייתה על המסמך, הוסיפו לה ״במסמך הזה״ ושלחו שוב.',
  connectFreeSolarTitle: 'Solar Free כבוי',
  connectFreeSolarBody:
    'הפעילו את Solar Free בהגדרות ← AI כדי להשתמש בו מיד, בלי התחברות. אפשר גם לבחור AI אחר.',
  freeSolarQuotaLine: 'נותרו היום {remaining} מתוך {limit} שיחות בחינם',
  freeSolarQuotaTip: 'נותרו היום {remaining} שיחות בחינם',
  freeSolarStatusOn: 'מחובר',
  freeSolarStatusInUse: 'מחובר · בשימוש',
  freeSolarStatusOff: 'לא מחובר',
  freeSolarBadgeFree: 'בחינם',
  freeSolarBadgeKey: 'מפתח אישי',
  freeSolarKeyOpen: 'שימוש במפתח Upstage שלי',
  freeSolarKeyTitle: 'מפתח API של Upstage',
  freeSolarKeyMake: 'יצירת מפתח',
  freeSolarKeyConnect: 'חיבור',
  freeSolarKeyCost: 'בשימוש במפתח Upstage שלכם, החיוב יורד מחשבון Upstage שלכם.',
  freeSolarKeyInUse: 'מפתח Upstage שלכם · ללא מגבלה יומית, בחיוב לחשבון Upstage',
  freeSolarKeyDisconnect: 'ניתוק המפתח',
  freeSolarKeyInvalid: 'אי אפשר להשתמש במפתח הזה. בדקו שהעתקתם את כל המפתח.',
  freeSolarKeyNetwork: 'לא ניתן היה לבדוק את המפתח. בדקו את החיבור לאינטרנט ולחצו שוב.',
  freeSolarOtherAi: 'הגדרות AI אחרות',
  freeSolarExhausted: '{limit} שיחות Solar Free של היום נוצלו. אפשר להשתמש בחינם שוב החל מ-{time}.',
  freeSolarStartTitle: 'להתחיל עם Solar Free',
  freeSolarStartBody:
    'בלי מפתח ובלי הרשמה, עד 100 שיחות בחינם ביום. משימה ארוכה עשויה להיחשב כמה שיחות. מה ששולחים ל-AI עובר ל-Upstage; בלי ההסכמה האופציונלית, השיחות אינן נשמרות.',
  guideOtherFreeTitle: 'חיבור AI חינמי אחר',
  guideOtherFreeBody: 'חיבור OpenRouter או Google Gemini.',
  freeSolarSectionTitle: 'שימוש בחינם',
  freeSolarSectionBody: 'גם בלי מינוי אפשר לחבר AI בחינם ולהשתמש בו מיד. יש מגבלה יומית.',
  freeSolarProvidedBy: 'AI בחינם שמספקת Upstage',
  freeSolarOfferTitle: 'לשלוח עכשיו עם Solar Free?',
  freeSolarOfferBody:
    'בחינם עד 100 שיחות ביום, בלי התחברות. משימה ארוכה עשויה להיחשב כמה שיחות. מה ששולחים עובר אל Upstage; בלי ההסכמה האופציונלית, השיחות אינן נשמרות.',
  freeSolarOfferSend: 'לשלוח עם Solar Free',
  freeSolarOfferOther: 'לחבר AI אחר',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'הגורם האוסף: Upstage',
  freeSolarNoticeLead:
    'לצורך מתן Solar Free נאסף המידע הבא באופן אוטומטי, בין אם הסכמתם ובין אם לא.',
  freeSolarNoticeItems:
    'פריטים: פרטי חיבור (IP), אסימון התקנה של האפליקציה, רישומי שימוש בשירות\nמטרה: אימות Solar Free, ניהול מגבלת השימוש, מניעת שימוש לרעה\nתקופת שמירה: שנה אחת',
  freeSolarPrivacyPolicy: 'מדיניות הפרטיות',
  freeSolarDataLead:
    'השיחות נשמרות רק אם מסכימים לשני הסעיפים שלמטה. בלי הסכמה, השיחות משמשות רק להפקת תשובות ואינן נשמרות.',
  freeSolarDataAll: 'הסכמה לכל הסעיפים האופציונליים',
  freeSolarDataUse: '[אופציונלי] 1. הסכמה לשימוש בתוכן השיחות',
  freeSolarDataUseDetail:
    'השיחות (בקשות ותשובות) נשמרות ומשמשות לאבחון השירות, להערכת מודלים ולאימון מודלים.\nתקופת שמירה: שנה אחת\nמודלים שאומנו בעזרתן אינם נמחקים.\nאפשר לסרב לתת הסכמה, והסירוב אינו מגביל את השימוש ב-Solar Free.',
  freeSolarDataUseTerms: 'תנאי השירות, סעיף 22',
  freeSolarDataPersonal: '[אופציונלי] 2. הסכמה לאיסוף מידע אישי ולשימוש בו',
  freeSolarDataPersonalDetail:
    'פריטים: מידע אישי שמופיע בשיחות\nמטרה: אבחון השירות, הערכת מודלים, אימון מודלים\nמידע אישי כמו מספרי טלפון וכתובות דוא"ל מוסתר לפני השמירה.\nתקופת שמירה: שנה אחת\nאפשר לסרב לתת הסכמה, והסירוב אינו מגביל את השימוש ב-Solar Free.',
  freeSolarDataDetails: 'פרטים',
  freeSolarDataWithdraw:
    'אפשר לכבות זאת בהגדרות בכל עת. אחרי הכיבוי לא נשמר עוד דבר, והנתונים המקוריים שנשמרו נמחקים אחרי 5 ימים.',
  freeSolarDataNoDrive: 'כל עוד ההסכמה מופעלת, קבצי Google Drive לא נשלחים ל-Solar Free.',
  freeSolarDataAgreedOn: 'ההסכמה ניתנה ב-{date}',
  freeSolarDataWithdrawn: 'מעכשיו לא נשמר דבר. הנתונים המקוריים שנשמרו יימחקו בעוד 5 ימים.',
  freeSolarMinAge:
    'Solar Free מיועד לבני 14 ומעלה בלבד. מתחת לגיל 14 נדרשת הסכמה של אפוטרופוס חוקי.',
  freeSolarTermsName: 'תנאי השירות של Upstage',
  freeSolarTermsPress: 'לחיצה על [{button}] נחשבת להסכמה ל{terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
