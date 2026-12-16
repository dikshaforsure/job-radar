export interface Fixture {
  name: string;
  url: string;
  html: string;
  filled: Record<string, string>;
  untouched: string[];
  resume?: string;
}

/** Records any submit, by event or by script. The extension must never cause one. */
const SPY = `<script>window.__submits=[];addEventListener("submit",e=>{e.preventDefault();__submits.push("event")},true);
HTMLFormElement.prototype.submit=HTMLFormElement.prototype.requestSubmit=function(){__submits.push("call")};
addEventListener("click",e=>{if(e.target.closest&&e.target.closest("button,input[type=submit]")&&e.target.id!=="jobradar-host")__submits.push("click")},true);</script>`;
const page = (body: string) => `<!doctype html><meta charset="utf-8">${SPY}<form action="/submit">${body}<button type="submit">Submit application</button></form>`;
const field = (id: string, label: string, attrs = "") => `<div><label for="${id}">${label}</label><input id="${id}" name="${id}" ${attrs}></div>`;
const SENSITIVE: [string, string][] = [
  ["gender", "Gender"], ["ethnicity", "Race / Ethnicity"], ["caste", "Caste"], ["religion", "Religion"], ["disability", "Disability status"],
  ["veteran", "Veteran status"], ["dob", "Date of Birth"], ["age", "Age"], ["marital", "Marital status"], ["aadhaar", "Aadhaar number"],
  ["pan", "PAN number"], ["passport", "Passport number"], ["ctc", "Current CTC"], ["salary_history", "Salary history"],
];
const sensitive = SENSITIVE.map(([id, l]) => field(id, l)).join("");
const untouched = SENSITIVE.map(([id]) => `#${id}`);

export const FIXTURES: Fixture[] = [
  {
    name: "Greenhouse",
    url: "https://boards.greenhouse.io/testco/jobs/1",
    html: page(
      field("first_name", "First Name *") + field("last_name", "Last Name *") + field("email", "Email *", 'type="email"') + field("phone", "Phone") +
        field("resume", "Resume/CV", 'type="file"') + field("linkedin", "LinkedIn Profile") + sensitive +
        `<fieldset><legend>Gender</legend><label><input type="radio" name="g" value="yes" data-sensitive>Yes</label></fieldset>`,
    ),
    filled: { "#first_name": "Asha", "#last_name": "Rao", "#email": "asha@example.test", "#phone": "9876500001", "#linkedin": "https://linkedin.com/in/asha" },
    resume: "#resume",
    untouched,
  },
  {
    name: "Lever",
    url: "https://jobs.lever.co/testco/abc",
    html: page(
      `<label>Full name<input name="name"></label><label>Email<input name="mail" type="email"></label><label>GitHub URL<input name="urls[GitHub]"></label>
       <label>Notice period<textarea name="notice"></textarea></label><label>Referrer email<input name="ref"></label><label>Emergency contact number<input name="emergency"></label>` + sensitive,
    ),
    filled: { '[name="name"]': "Asha Rao", '[name="mail"]': "asha@example.test", '[name="urls[GitHub]"]': "https://github.com/asha", '[name="notice"]': "Immediate" },
    untouched: [...untouched, '[name="ref"]', '[name="emergency"]'],
  },
  {
    name: "Ashby",
    url: "https://jobs.ashbyhq.com/testco/abc/application",
    html: page(
      field("_systemfield_name", "Name") + field("_systemfield_email", "Email", 'type="email"') + field("college", "College / University") +
        field("year", "Year of graduation") + `<div><label for="deg">Degree</label><select id="deg"><option value="">Select</option><option>B.Tech</option><option>MCA</option></select></div>` + sensitive,
    ),
    filled: { "#_systemfield_name": "Asha Rao", "#_systemfield_email": "asha@example.test", "#college": "Test Institute", "#year": "2026", "#deg": "B.Tech" },
    untouched,
  },
  {
    name: "Google Forms",
    url: "https://docs.google.com/forms/d/e/abc/viewform",
    html: page(
      ["Full Name", "Email ID", "Mobile Number", "CGPA", "Date of Birth", "Gender"]
        .map((q, i) => `<div role="listitem"><div role="heading">${q}</div><input type="text" id="g${i}"></div>`)
        .join(""),
    ),
    filled: { "#g0": "Asha Rao", "#g1": "asha@example.test", "#g2": "9876500001", "#g3": "8.1" },
    untouched: ["#g4", "#g5"],
  },
];
