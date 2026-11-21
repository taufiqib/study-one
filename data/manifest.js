/*
 * כאן מגדירים את הקורסים ואת קובצי הנושאים.
 * כל קורס מחולק לנושאים. נושא יכול להימשך על פני כמה שיעורים.
 *
 * להוספת נושא חדש:
 *   1. שמים את הקובץ (למשל topic-01.js) בתיקייה של הקורס בתוך data/
 *   2. מוסיפים את הנתיב שלו לרשימת files של הקורס כאן למטה
 */
window.STUDY_MANIFEST = {
  siteTitle: "מערכת לימוד למבחנים",
  subtitle: "סיכומים מורחבים, מושגים, נקודות שהמרצה הדגיש ותרגול – לכל קורס",

  courses: [
    {
      id: "857",
      name: "שיטות מחקר בארגונים",
      lecturer: "קורס 857",
      icon: "🔬",
      files: [
        "data/857/topic-00.js",
        "data/857/topic-01.js",
        "data/857/topic-02.js",
        "data/857/topic-03.js",
        "data/857/topic-04.js",
        "data/857/topic-05.js",
        "data/857/topic-06.js",
        "data/857/topic-07.js",
      ],
    },
    {
      id: "962",
      name: "יישומי AI בתהליכי משאבי אנוש",
      lecturer: "קורס 962",
      icon: "🤖",
      files: [
        "data/962/topic-00.js",
        "data/962/topic-01.js",
        "data/962/topic-02.js",
        "data/962/topic-03.js",
        "data/962/topic-04.js",
        "data/962/topic-05.js",
        "data/962/topic-06.js",
        "data/962/topic-07.js",
        "data/962/topic-08.js",
        "data/962/topic-09.js",
        "data/962/topic-10.js",
        "data/962/topic-11.js",
        "data/962/topic-12.js",
      ],
    },
    {
      id: "983",
      name: "פיתוח כישורי ניהול",
      lecturer: "קורס 983",
      icon: "🧭",
      files: [
        "data/983/topic-00.js",   // מידע על הקורס: מבנה, עבודה ומבחן
        "data/983/topic-01.js",   // שינוי הרגלים ואיזון בין P ל-PC
        "data/983/topic-02.js",   // פרואקטיביות
        "data/983/topic-03.js",   // ארבעת סגנונות התקשורת
        "data/983/topic-04.js",   // איך לעבוד עם כל סגנון
        "data/983/topic-05.js",   // פרזנטציה מול קהל: מבוא ופחד קהל
        "data/983/topic-06.js",   // הכנה ומבנה של הדרכה (עוד לא הושלם)
        "data/983/topic-07.js",   // בניית מצגת אפקטיבית (עוד לא נלמד, מהמצגת בלבד)
        "data/983/topic-08.js",   // שפת גוף (עוד לא נלמד בצורה מסודרת)
      ],
    },
    {
      id: "984",
      name: "תקשורת פנים ארגונית",
      lecturer: "קורס 984",
      icon: "💬",
      files: [
        "data/984/topic-00.js",
        "data/984/topic-01.js",
        "data/984/topic-02.js",
        "data/984/topic-03.js",
        "data/984/topic-04.js",
        "data/984/topic-05.js",
        "data/984/topic-06.js",
        "data/984/topic-07.js",
      ],
    },
  ],
};
