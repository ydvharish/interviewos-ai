"""Local English-language practice bank. Each topic supplies its own concept anchors."""

TOPICS = {
    "Python": [
        ("lazy iteration with generators", "iterator", "yield", "memory"),
        ("mutable default arguments", "definition", "shared", "mutation"),
        ("resource cleanup with context managers", "exception", "release", "with"),
        ("concurrent I/O in Python", "blocking", "async", "event loop"),
    ],
    "SQL": [
        ("choosing an index for a query", "selectivity", "query plan", "write"),
        ("combining rows with an outer join", "null", "matching", "left"),
        ("transaction isolation", "concurrent", "read", "consistency"),
        ("calculating a rolling total", "partition", "window", "order"),
    ],
    "Docker": [
        ("container image layers", "cache", "build", "layer"),
        ("persistence across container restarts", "volume", "filesystem", "mount"),
        ("service readiness in containers", "health", "dependency", "retry"),
    ],
    "React": [
        ("sharing component state", "parent", "props", "state"),
        ("effect cleanup", "dependency", "cleanup", "unmount"),
        ("rendering an editable list", "key", "identity", "state"),
    ],
    "JavaScript": [
        ("handling asynchronous operations", "promise", "await", "error"),
        ("lexical closures", "scope", "function", "variable"),
        ("browser event propagation", "target", "bubble", "capture"),
    ],
    "Machine learning": [
        ("evaluating a classifier on imbalanced data", "recall", "precision", "baseline"),
        ("preventing train-test leakage", "split", "training", "validation"),
        ("monitoring a model after deployment", "drift", "distribution", "performance"),
    ],
    "LLM evaluation": [
        ("designing a model evaluation rubric", "criteria", "examples", "agreement"),
        ("comparing two model responses", "blind", "preference", "bias"),
        ("measuring reliability on long-horizon tasks", "reproducibility", "variance", "success"),
    ],
    "Data Structures": [
        ("choosing between a hash table and a sorted index", "lookup", "range", "order"),
        ("finding a path through a weighted graph", "distance", "weights", "queue"),
        ("maintaining a sliding window over a stream", "window", "eviction", "memory"),
    ],
    "Git": [
        ("reverting a published change", "commit", "history", "conflict"),
        ("isolating a regression across revisions", "good", "bad", "test"),
        ("resolving diverging development branches", "merge", "conflict", "review"),
    ],
    "Linux": [
        ("diagnosing a process blocked on disk I/O", "latency", "queue", "utilization"),
        ("sharing files using directory permissions", "group", "execute", "read"),
        ("restarting a service with outstanding work", "signal", "timeout", "shutdown"),
    ],
    "System Design": [
        ("coordinating concurrent writes", "transaction", "version", "retry"),
        ("handling a sudden traffic spike", "capacity", "queue", "backpressure"),
        ("refreshing hot cache entries", "expiry", "stale", "load"),
    ],
    "Data Analysis": [
        ("combining conversion rates across cohorts", "weight", "denominator", "population"),
        ("working with missing observations", "missing", "bias", "assumption"),
        ("evaluating an experiment", "baseline", "randomization", "uncertainty"),
    ],
    "APIs": [
        ("paginating a changing collection", "cursor", "order", "limit"),
        ("validating incoming data", "schema", "type", "range"),
        ("versioning an endpoint used by older clients", "compatibility", "contract", "migration"),
    ],
    "Cloud": [
        ("operating within service quotas", "capacity", "limit", "retry"),
        ("scaling a worker pool", "queue", "concurrency", "latency"),
        ("restoring a service after an outage", "backup", "recovery", "test"),
    ],
    "Kubernetes": [
        ("checking application readiness", "traffic", "probe", "dependency"),
        ("setting resource requests and limits", "scheduler", "memory", "cpu"),
        ("rolling out a new service version", "replica", "health", "rollback"),
    ],
    "Testing": [
        ("isolating automated tests", "fixture", "state", "cleanup"),
        ("testing a time-dependent feature", "clock", "boundary", "repeatable"),
        ("triaging a flaky integration check", "logs", "reproduce", "dependency"),
    ],
    "C++": [
        ("managing a resource with RAII", "lifetime", "destructor", "scope"),
        ("choosing ownership for a shared object", "ownership", "lifetime", "reference"),
        ("validating iterator use after a container change", "position", "invalidation", "allocation"),
    ],
    "Software engineering": [
        ("validating a change before release", "test", "regression", "rollback"),
        ("recovering from an interrupted write", "transaction", "retry", "idempotent"),
        ("diagnosing a slow service", "latency", "measure", "bottleneck"),
        ("selecting a data structure", "complexity", "lookup", "memory"),
    ],
}
ALIASES = {"postgresql":"SQL", "postgres":"SQL", "mysql":"SQL", "sqlite":"SQL",
           "ml":"Machine learning", "scikit-learn":"Machine learning", "pytorch":"Machine learning",
           "ai":"Machine learning", "llm":"LLM evaluation","llms":"LLM evaluation", "react.js":"React", "typescript":"JavaScript",
           "backend":"APIs", "data science":"Data Analysis", "dsa":"Data Structures"}

TECHNICAL = {
    "beginner": [
        "Explain {topic} in your own words. Give one example.",
        "What problem does {topic} solve? Walk through a simple case.",
        "Show how you would demonstrate {topic} to a teammate.",
        "Describe a common mistake with {topic} and how to recognize it.",
    ],
    "intermediate": [
        "You are implementing a feature that involves {topic}. Describe your approach and one trade-off.",
        "A test related to {topic} fails intermittently. How would you narrow down the cause?",
        "Compare two approaches to {topic}. What evidence would guide your choice?",
        "How would you test edge cases for {topic} before a release?",
    ],
    "advanced": [
        "Design for {topic} under a tenfold increase in load. Specify constraints and a validation plan.",
        "An incident involves {topic} across two services. How would you test competing hypotheses?",
        "Under strict latency and cost limits, how would you redesign {topic}? Explain the failure modes.",
        "A migration changes {topic} while users are active. Outline rollout, measurements, and rollback.",
    ],
}
PEOPLE = {
    "behavioral": ["Describe a disagreement about {skill}. What did you do and what changed?",
                   "Tell me about feedback on work involving {skill}. How did you act on it?",
                   "Describe a time you had to communicate uncertainty about {skill}."],
    "hr": ["Why does work involving {skill} fit your goals for this role?",
           "Which aspect of {skill} would you like to develop and how would you measure progress?",
           "How would you explain the value of {skill} to a colleague outside your team?"],
    "project-based": ["Choose a project where {skill} was relevant. What did you personally contribute?",
                      "Pick a project decision involving {skill}. What alternative did you consider?",
                      "How did you validate a project outcome related to {skill}?"],
    "resume-based": ["Choose an experience you listed that relates to {skill}. Walk me through it.",
                     "Which example from your experience best demonstrates {skill}? What evidence supports it?",
                     "Using an example you can share, explain a lesson you learned about {skill}."],
}
LEVEL_PROBE = {"beginner":"Use one concrete example.", "intermediate":"Explain your reasoning and the outcome.",
               "advanced":"Compare alternatives, competing constraints, and measurable impact."}

def _topic_set(skill):
    canonical = ALIASES.get(skill.casefold()) or next((key for key in TOPICS if key.casefold() == skill.casefold()), None)
    if canonical:
        return TOPICS[canonical]
    return [(f"choosing an approach in {skill}", "requirements", "trade-off", "validation"),
            (f"testing a change involving {skill}", "baseline", "test", "result"),
            (f"diagnosing a failure involving {skill}", "reproduce", "hypothesis", "measure")]

def generate(config, count):
    """Round-robin coverage by confirmed skill, varying concept and question form."""
    skills = config["skills"] or ["Software engineering"]
    level = config["difficulty"]
    category = config["category"]
    role = config["role"]
    questions = []
    for n in range(count):
        skill = skills[n % len(skills)]
        cycle = n // len(skills)
        subject = _topic_set(skill)
        topic, *anchors = subject[cycle % len(subject)]
        variant = cycle // len(subject)
        current_category = ("technical", "behavioral", "scenario-based")[n % 3] if category == "mixed" else category
        if current_category in PEOPLE:
            prompts = PEOPLE[current_category]
            prompt = prompts[cycle % len(prompts)].format(skill=skill)
            focus = ("the initial constraint", "your own contribution", "evidence of impact",
                     "another possible approach", "what you learned", "how to reproduce the result",
                     "feedback from the team", "your next experiment", "your success criterion")[cycle // len(prompts) % 9]
            prompt += f" Focus on {focus}. " + LEVEL_PROBE[level]
            anchors = []
        else:
            prompt = TECHNICAL[level][variant % len(TECHNICAL[level])].format(topic=topic)
            if variant >= len(TECHNICAL[level]):
                focus = ("a constrained budget", "a new team member", "a legacy system")[variant // len(TECHNICAL[level]) % 3]
                prompt += f" Consider {focus}."
            if current_category == "scenario-based":
                prompt = f"Scenario: you own a release for the {role} role. " + prompt
        questions.append({"text": prompt, "skill": skill, "criteria": anchors, "expected_answer": "", "source":"bank"})
    return questions
