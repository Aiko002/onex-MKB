// Three short tips for each page, behind the header's bulb. The first visit
// opens them by itself (main.js); nothing else does.

const TIPS = {
  'job-matches': {
    title: 'Job board',
    tips: [
      { title: 'It follows your resume', text: 'The match % compares each posting with your skills, years and roles. Change the resume and the list changes.' },
      { title: 'Open a job before you apply', text: 'Press it to read the description, the skills you share with it, and the ones it asks for that you have not listed.' },
      { title: 'Widen with a related role', text: 'Open Job role and switch on a good fit. The number beside it is how many jobs it adds.' },
    ],
  },
  'my-profiles': {
    title: 'Profile',
    tips: [
      { title: 'Start from your resume', text: 'Upload it once. It fills the form for you to check, and nothing is saved until you press Save.' },
      { title: 'Keep a profile per kind of job', text: 'Each profile has its own details, answers and letters. The extension fills from the one selected here.' },
      { title: 'Name a custom field as the form does', text: 'Under Custom fields, one called “Visa status” fills any question with those words in it.' },
    ],
  },
  'answer-studio': {
    title: 'Answer Studio',
    tips: [
      { title: 'Save what you send', text: 'Saved answers fill the same question on the next application, straight from the extension.' },
      { title: 'Use the question as the form words it', text: 'The closer the wording, the surer the extension is that it has the right answer.' },
      { title: 'Watch the characters', text: 'Many forms cut an answer off at 500 or 1,000 characters. The count is beside the box.' },
    ],
  },
  'cover-letter': {
    title: 'Cover Letter',
    tips: [
      { title: 'Pick a matched job', text: 'It brings the company, role and description with it, and shows which of your skills it asks for.' },
      { title: 'Start from a letter you like', text: 'It is copied for the new job, so the one you started from stays as it was.' },
      { title: 'Fill in the brackets', text: 'An outline marks what only you can write [like this]. Replace each one before you send it.' },
    ],
  },
  settings: {
    title: 'Settings',
    tips: [
      { title: 'There is no account', text: 'What you save is kept in this browser. Another browser or computer starts empty.' },
      { title: 'Your name comes from your profile', text: 'Change it on the Profile page and it changes here too.' },
      { title: 'Clearing site data clears this', text: 'If your browser clears this site’s data, your profiles and answers go with it.' },
    ],
  },
};

export const tipsFor = (view) => TIPS[view] ?? TIPS['my-profiles'];
