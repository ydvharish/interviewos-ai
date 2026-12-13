// Each row is a topic with one question per difficulty level. Only skills
// confirmed by the candidate, or a neutral practice topic, are selected.
const topics = [
  ["Python", "How does a list differ from a tuple in Python?", "When would a generator reduce memory use in a Python pipeline?", "How would you diagnose rising memory usage in a long-running Python worker?"],
  ["JavaScript", "How do let and const differ?", "How does the event loop affect a promise callback?", "How would you keep a JavaScript interface responsive while processing a large file?"],
  ["TypeScript", "What does an optional property in an interface mean?", "How does narrowing make a union type safer to use?", "How would you safely model versioned API responses from a service you do not control?"],
  ["React", "How do props and state differ?", "What problems can a missing effect dependency cause?", "How would you diagnose and reduce rerenders in a large React list?"],
  ["SQL", "What is the difference between WHERE and HAVING?", "When can a LEFT JOIN accidentally behave like an INNER JOIN?", "How would you investigate a query that slows down as one tenant grows?"],
  ["Git", "How do the working tree and staging area differ?", "When would you revert a commit on a shared branch?", "How would you isolate a regression in a long history of merged changes?"],
  ["Docker", "How do a container and an image differ?", "How does Docker layer caching affect build times?", "How would you make a container build reproducible across a development team?"],
  ["Linux", "How do read, write and execute permissions affect a directory?", "How would you find which process is using a listening port?", "How would you distinguish CPU saturation from storage contention on a Linux host?"],
  ["Machine learning", "Why separate training data from test data?", "How would you evaluate a classifier on an imbalanced dataset?", "How would you investigate a model whose offline accuracy rises while production outcomes worsen?"],
  ["Data science", "What does the median describe about a dataset?", "How could missing values bias your analysis?", "How would you design an experiment when users in different groups influence one another?"],
  ["LLM", "What is a token in a language model?", "How would you evaluate answers from a retrieval-augmented assistant?", "How would you distinguish retrieval failures from generation failures in a changing corpus?"],
  ["Data structures", "How do a stack and a queue differ?", "When would a hash map be a poor choice for range queries?", "How would you maintain an approximate frequency ranking in a stream with limited memory?"],
  ["System design", "What does a load balancer do?", "How do you decide which data to cache?", "How would you recover from a regional outage while limiting duplicate writes?"],
  ["Backend", "What does an HTTP status code communicate?", "How would you paginate a list that changes frequently?", "How would you make a job retry safe after a worker crashes during processing?"],
  ["Java", "How do a class and an instance differ in Java?", "When would you select a Set instead of a List?", "How would you investigate a latency spike related to garbage collection?"],
  ["Kubernetes", "What is a Kubernetes pod?", "How do readiness and liveness checks differ?", "How would you roll out a schema-changing service with minimal disruption?"],
  ["Testing", "What makes a test repeatable?", "How do you decide what to mock in an integration test?", "How would you diagnose and reduce flakiness in a test that fails only under load?"]
];
const neutral = [
  ["How do you check whether your solution meets a requirement?", "How do you choose test cases for a change with unclear requirements?", "How would you validate a change whose most serious failure occurs rarely?"],
  ["Describe a bug you fixed and how you checked the result.", "How do you narrow down a bug when logs are incomplete?", "How would you isolate a failure involving several independently deployed services?"],
  ["How would you explain an unfamiliar concept to a teammate?", "What makes a technical trade-off worth documenting?", "How would you convey a risky technical decision to stakeholders with conflicting priorities?"],
  ["Which input cases would you test first?", "How would you measure the effect of a performance change?", "How would you choose between two designs when production data is incomplete?"],
  ["How do you split a large task into smaller steps?", "When would you change the scope of a feature during implementation?", "How would you prioritize reliability work against a fixed delivery date?"]
];
const behavioral = [
  "Describe a time when you clarified an ambiguous requirement.",
  "Tell me about a disagreement and how you reached a decision.",
  "Describe an error you owned and what you did after discovering it.",
  "How have you used feedback to improve the way you work?",
  "Tell me about a time you had to learn a skill quickly.",
  "How do you communicate a delay to someone depending on your work?",
  "Give an example of helping a teammate get unstuck.",
  "Describe a project where you needed to balance quality and time.",
  "Describe how you prioritized two important tasks with the same deadline.",
  "How do you handle a request whose expected outcome is unclear?"
];
const topicTemplates = [
  ["What problem does {skill} solve?", "What would lead you to choose {skill} for a small project?", "Which constraints might lead you to replace {skill} in an existing system?"],
  ["Describe a simple example that uses {skill}.", "How would you verify the behavior of a change involving {skill}?", "How would you investigate an intermittent problem involving {skill}?"],
  ["Which part of {skill} did you learn first and why?", "What common mistake have you seen with {skill}, and how would you catch it?", "How would you compare two approaches using {skill} under realistic conditions?"],
  ["Name one limitation of {skill}.", "What trade-off matters most when using {skill}?", "Describe a failure mode of {skill} and a recovery plan."],
  ["What inputs do you need to start working with {skill}?", "How would you document a workflow involving {skill}?", "How would you safely roll out a major change involving {skill}?"]
];
export function bankQuestions(config) {
  const level = ["beginner", "intermediate", "advanced"].indexOf(config.difficulty);
  const category = String(config.category || "technical").toLowerCase();
  const people = behavioral.map(text => ({text, skill:"Communication"}));
  if (["behavioral", "behavioural", "hr"].includes(category)) return people;
  const skills = [...new Set((config.skills || []).map(s => String(s).trim()).filter(Boolean))];
  const byTopic = skills.map(skill => {
    const canonical = topics.find(row => row[0].toLowerCase() === skill.toLowerCase());
    const list = topicTemplates.map(row => ({skill, text:row[level].replace("{skill}", () => skill)}));
    if (canonical) list.unshift({skill, text:canonical[level + 1]});
    return list;
  });
  const questions = [];
  for (let i = 0; i <= topicTemplates.length; i++) {
    for (const group of byTopic) if (group[i]) questions.push(group[i]);
  }
  const general = neutral.map(row => ({text:row[level], skill:"Problem solving"}));
  const role = String(config.role || "").trim();
  if (role) general.unshift({text:"What would you prioritize during your first month in a " + role + " role, and why?", skill:"Role preparation"});
  if (!skills.length) general.push(...topics.map(row => ({text:row[level+1],skill:row[0]})));
  questions.push(...general);
  if (category === "mixed") {
    const mixed = [];
    for (let i = 0; i < Math.max(questions.length, people.length); i++) {
      if (questions[i]) mixed.push(questions[i]);
      if (people[i]) mixed.push(people[i]);
    }
    return mixed;
  }
  return questions;
}
