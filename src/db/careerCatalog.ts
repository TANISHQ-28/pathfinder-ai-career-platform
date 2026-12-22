import type { CareerRoleSkillReq } from '../types.ts';

export interface SeedCareerRole {
  slug: string;
  title: string;
  category: string;
  description: string;
  recommendedTech: string[];
  essentialSkills: CareerRoleSkillReq[];
}

export const CAREER_ROLE_CATALOG: SeedCareerRole[] = [
  {
    slug: 'data-scientist',
    title: 'Data Scientist',
    category: 'Data & AI',
    description:
      'Turns messy operational datasets into predictive models, rigorous experiments, and clear business decisions.',
    recommendedTech: ['Python', 'SQL', 'Pandas', 'Scikit-learn', 'PyTorch', 'Jupyter'],
    essentialSkills: [
      {
        skill: 'Python',
        requiredProficiency: 82,
        importance: 'Core',
        whyItMatters: 'Primary language for data cleaning, modeling, and reproducible notebooks.',
        suggestedResource: 'Build an end-to-end tabular pipeline with pandas and scikit-learn.',
      },
      {
        skill: 'SQL',
        requiredProficiency: 85,
        importance: 'Core',
        whyItMatters: 'Extracting cohorts, features, and metrics reliably from production warehouses.',
        suggestedResource: 'Practice window functions, CTEs, and cohort retention queries.',
      },
      {
        skill: 'Statistics & Probability',
        requiredProficiency: 78,
        importance: 'Core',
        whyItMatters: 'Validating A/B tests, confidence intervals, and preventing false conclusions.',
        suggestedResource: 'Design and analyze a simulated conversion experiment with p-values.',
      },
      {
        skill: 'Machine Learning',
        requiredProficiency: 76,
        importance: 'Important',
        whyItMatters: 'Choosing baselines, tuning cross-validation, and interpreting model errors.',
        suggestedResource: 'Compare logistic regression, random forest, and gradient boosting on real data.',
      },
      {
        skill: 'Data Visualization',
        requiredProficiency: 70,
        importance: 'Important',
        whyItMatters: 'Explaining trade-offs clearly to non-technical stakeholders.',
        suggestedResource: 'Ship a concise interactive dashboard highlighting one key insight.',
      },
      {
        skill: 'Model Deployment',
        requiredProficiency: 60,
        importance: 'Bonus',
        whyItMatters: 'Separates production-ready candidates from notebook-only learners.',
        suggestedResource: 'Wrap a trained model in a simple REST API and test latency.',
      },
    ],
  },
  {
    slug: 'data-analyst',
    title: 'Data Analyst',
    category: 'Data & AI',
    description:
      'Answers high-impact business questions through SQL analysis, KPI design, clean dashboards, and stakeholder storytelling.',
    recommendedTech: ['SQL', 'Excel', 'Python', 'Tableau', 'Power BI', 'Looker'],
    essentialSkills: [
      {
        skill: 'SQL',
        requiredProficiency: 88,
        importance: 'Core',
        whyItMatters: 'Used daily to slice product funnels, revenue, and operational trends.',
        suggestedResource: 'Solve real analytics case prompts with joins, aggregations, and window functions.',
      },
      {
        skill: 'Data Visualization',
        requiredProficiency: 82,
        importance: 'Core',
        whyItMatters: 'Executive decisions depend on clean, unambiguous charts.',
        suggestedResource: 'Build a focused KPI dashboard answering three concrete business questions.',
      },
      {
        skill: 'Excel & Spreadsheets',
        requiredProficiency: 80,
        importance: 'Core',
        whyItMatters: 'Fast ad-hoc modeling, pivot analysis, and cross-team sharing.',
        suggestedResource: 'Create a reusable cohort analysis template with dynamic formulas.',
      },
      {
        skill: 'Statistics & Probability',
        requiredProficiency: 68,
        importance: 'Important',
        whyItMatters: 'Distinguishing signal from noise when evaluating trends.',
        suggestedResource: 'Review variance, sampling bias, and hypothesis testing basics.',
      },
      {
        skill: 'Python',
        requiredProficiency: 62,
        importance: 'Important',
        whyItMatters: 'Automates repetitive cleaning and unlocks richer exploratory scripts.',
        suggestedResource: 'Write a clean data-cleaning script exporting validated CSV outputs.',
      },
      {
        skill: 'Product Metrics',
        requiredProficiency: 70,
        importance: 'Bonus',
        whyItMatters: 'Connects raw numbers to retention, activation, and revenue levers.',
        suggestedResource: 'Define a north-star metric tree for a familiar consumer app.',
      },
    ],
  },
  {
    slug: 'ai-ml-engineer',
    title: 'AI / ML Engineer',
    category: 'Data & AI',
    description:
      'Builds, evaluates, and deploys reliable machine learning systems and LLM-powered features into production software.',
    recommendedTech: ['Python', 'PyTorch', 'FastAPI', 'Docker', 'Vector DBs', 'LLM APIs'],
    essentialSkills: [
      {
        skill: 'Python',
        requiredProficiency: 88,
        importance: 'Core',
        whyItMatters: 'Foundation for training pipelines, evaluation harnesses, and API backends.',
        suggestedResource: 'Refactor a notebook prototype into typed, modular Python packages.',
      },
      {
        skill: 'Machine Learning',
        requiredProficiency: 82,
        importance: 'Core',
        whyItMatters: 'Deep intuition for overfitting, error analysis, and benchmark design.',
        suggestedResource: 'Train and evaluate a classifier with reproducible experiment tracking.',
      },
      {
        skill: 'LLM & RAG Systems',
        requiredProficiency: 78,
        importance: 'Core',
        whyItMatters: 'Core skill for modern applied AI features with grounded citations.',
        suggestedResource: 'Build a retrieval pipeline with chunking experiments and eval assertions.',
      },
      {
        skill: 'API Development',
        requiredProficiency: 76,
        importance: 'Important',
        whyItMatters: 'Models only create value when reliably served behind clean APIs.',
        suggestedResource: 'Expose a model inference endpoint with request validation and caching.',
      },
      {
        skill: 'Docker & Deployment',
        requiredProficiency: 70,
        importance: 'Important',
        whyItMatters: 'Ensures consistent runtime environments from local dev to cloud.',
        suggestedResource: 'Containerize an inference service and verify health checks.',
      },
      {
        skill: 'SQL',
        requiredProficiency: 65,
        importance: 'Bonus',
        whyItMatters: 'Needed for curating training datasets and logging evaluation metrics.',
        suggestedResource: 'Store evaluation runs and prompt versions in a relational schema.',
      },
    ],
  },
  {
    slug: 'backend-developer',
    title: 'Backend Developer',
    category: 'Software Engineering',
    description:
      'Architects reliable APIs, relational data models, authentication flows, and scalable server-side systems.',
    recommendedTech: ['Node.js', 'Python', 'PostgreSQL', 'Redis', 'Docker', 'REST APIs'],
    essentialSkills: [
      {
        skill: 'API Development',
        requiredProficiency: 86,
        importance: 'Core',
        whyItMatters: 'Designing predictable endpoints, status codes, pagination, and error contracts.',
        suggestedResource: 'Build a versioned REST API with input validation and integration tests.',
      },
      {
        skill: 'SQL',
        requiredProficiency: 84,
        importance: 'Core',
        whyItMatters: 'Schema normalization, indexing, and safe transactional queries.',
        suggestedResource: 'Design a multi-table relational schema and inspect query plans with EXPLAIN.',
      },
      {
        skill: 'Authentication & Security',
        requiredProficiency: 78,
        importance: 'Core',
        whyItMatters: 'Protecting user credentials, sessions, and role-based access.',
        suggestedResource: 'Implement salted password hashing and protected middleware routes.',
      },
      {
        skill: 'System Design',
        requiredProficiency: 72,
        importance: 'Important',
        whyItMatters: 'Balancing caching, queues, and bottlenecks under realistic load.',
        suggestedResource: 'Diagram a rate-limited URL shortener or notification queue.',
      },
      {
        skill: 'Testing & Debugging',
        requiredProficiency: 74,
        importance: 'Important',
        whyItMatters: 'Prevents regressions when refactoring business logic.',
        suggestedResource: 'Add unit and API contract tests covering core error paths.',
      },
      {
        skill: 'Docker & Deployment',
        requiredProficiency: 66,
        importance: 'Bonus',
        whyItMatters: 'Smooth shipping, environment parity, and cloud rollouts.',
        suggestedResource: 'Write a clean Dockerfile and CI test workflow.',
      },
    ],
  },
  {
    slug: 'full-stack-developer',
    title: 'Full Stack Developer',
    category: 'Software Engineering',
    description:
      'Owns complete web products end to end—from responsive user interfaces to backend APIs and persistent databases.',
    recommendedTech: ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Tailwind CSS', 'Git'],
    essentialSkills: [
      {
        skill: 'JavaScript & TypeScript',
        requiredProficiency: 85,
        importance: 'Core',
        whyItMatters: 'Shared language across client interfaces and server APIs.',
        suggestedResource: 'Build a strictly typed CRUD module with shared request/response types.',
      },
      {
        skill: 'React & Frontend UI',
        requiredProficiency: 84,
        importance: 'Core',
        whyItMatters: 'Managing state, forms, routing, accessibility, and responsive layouts.',
        suggestedResource: 'Create a dashboard view with loading, empty, and inline validation states.',
      },
      {
        skill: 'API Development',
        requiredProficiency: 78,
        importance: 'Core',
        whyItMatters: 'Connects UI interactions reliably to validated server operations.',
        suggestedResource: 'Wire a React frontend cleanly to REST endpoints with error handling.',
      },
      {
        skill: 'SQL',
        requiredProficiency: 76,
        importance: 'Important',
        whyItMatters: 'Persisting user accounts, settings, and domain data cleanly.',
        suggestedResource: 'Normalize a 4-table schema with foreign keys and cascade deletes.',
      },
      {
        skill: 'Authentication & Security',
        requiredProficiency: 72,
        importance: 'Important',
        whyItMatters: 'Keeps user-owned records isolated and prevents common web flaws.',
        suggestedResource: 'Enforce per-user ownership checks on every protected API handler.',
      },
      {
        skill: 'Git & Collaboration',
        requiredProficiency: 75,
        importance: 'Bonus',
        whyItMatters: 'Essential for clean pull requests, code review, and team shipping.',
        suggestedResource: 'Ship a small app using feature branches and clear commit messages.',
      },
    ],
  },
  {
    slug: 'cloud-engineer',
    title: 'Cloud Engineer',
    category: 'Infrastructure & DevOps',
    description:
      'Automates resilient cloud infrastructure, CI/CD pipelines, container deployments, security policies, and observability.',
    recommendedTech: ['AWS / GCP', 'Docker', 'Kubernetes', 'Terraform', 'Linux', 'GitHub Actions'],
    essentialSkills: [
      {
        skill: 'Linux & Networking',
        requiredProficiency: 84,
        importance: 'Core',
        whyItMatters: 'Diagnosing DNS, TLS, ports, processes, and permissions swiftly.',
        suggestedResource: 'Debug a containerized web service using curl, logs, and port inspection.',
      },
      {
        skill: 'Docker & Deployment',
        requiredProficiency: 86,
        importance: 'Core',
        whyItMatters: 'Core unit of modern cloud packaging and repeatable builds.',
        suggestedResource: 'Build a slim multi-stage Dockerfile for a production API.',
      },
      {
        skill: 'Cloud Platforms',
        requiredProficiency: 80,
        importance: 'Core',
        whyItMatters: 'Understanding IAM, managed databases, storage buckets, and serverless compute.',
        suggestedResource: 'Deploy a stateless web app connected to a managed PostgreSQL instance.',
      },
      {
        skill: 'CI/CD Automation',
        requiredProficiency: 76,
        importance: 'Important',
        whyItMatters: 'Automating lint, test, and safe deployments on every push.',
        suggestedResource: 'Configure a pipeline that runs tests before container build.',
      },
      {
        skill: 'Infrastructure as Code',
        requiredProficiency: 72,
        importance: 'Important',
        whyItMatters: 'Prevents manual configuration drift across environments.',
        suggestedResource: 'Model a small cloud network and database setup in Terraform.',
      },
      {
        skill: 'Monitoring & Logging',
        requiredProficiency: 68,
        importance: 'Bonus',
        whyItMatters: 'Detects outages and slow endpoints before users complain.',
        suggestedResource: 'Add structured JSON logging and uptime health probes.',
      },
    ],
  },
  {
    slug: 'frontend-engineer',
    title: 'Frontend Engineer',
    category: 'Software Engineering',
    description:
      'Crafts fast, accessible, resilient web interfaces with strong component architecture, visual polish, and state discipline.',
    recommendedTech: ['React', 'TypeScript', 'Tailwind CSS', 'Next.js', 'Playwright', 'Figma'],
    essentialSkills: [
      {
        skill: 'React & Frontend UI',
        requiredProficiency: 88,
        importance: 'Core',
        whyItMatters: 'Building maintainable component trees and predictable client state.',
        suggestedResource: 'Build a filterable, keyboard-accessible table and drawer interface.',
      },
      {
        skill: 'JavaScript & TypeScript',
        requiredProficiency: 86,
        importance: 'Core',
        whyItMatters: 'Eliminating runtime bugs across async fetches and complex forms.',
        suggestedResource: 'Convert a multi-step form to strict TypeScript discriminated unions.',
      },
      {
        skill: 'CSS & Responsive Design',
        requiredProficiency: 84,
        importance: 'Core',
        whyItMatters: 'Ensuring layouts hold up cleanly from phone screens to wide monitors.',
        suggestedResource: 'Audit a dashboard for mobile overflow, contrast, and spacing rhythm.',
      },
      {
        skill: 'Accessibility',
        requiredProficiency: 74,
        importance: 'Important',
        whyItMatters: 'Semantic HTML, focus management, ARIA labels, and contrast compliance.',
        suggestedResource: 'Navigate your app using only Tab, Enter, and Escape keys.',
      },
      {
        skill: 'Testing & Debugging',
        requiredProficiency: 70,
        importance: 'Important',
        whyItMatters: 'Verifies user flows and catches layout or network regressions.',
        suggestedResource: 'Add component and end-to-end smoke tests for critical actions.',
      },
      {
        skill: 'API Development',
        requiredProficiency: 58,
        importance: 'Bonus',
        whyItMatters: 'Helps collaborate smoothly on data contracts and error shapes.',
        suggestedResource: 'Write a clean typed fetch wrapper handling retries and auth headers.',
      },
    ],
  },
  {
    slug: 'cybersecurity-analyst',
    title: 'Cybersecurity Analyst',
    category: 'Security & Risk',
    description:
      'Protects applications, cloud assets, and networks through threat modeling, log investigation, hardening, and incident response.',
    recommendedTech: ['Linux', 'Wireshark', 'Python', 'OWASP Top 10', 'Cloud IAM', 'SIEM'],
    essentialSkills: [
      {
        skill: 'Linux & Networking',
        requiredProficiency: 85,
        importance: 'Core',
        whyItMatters: 'Reading packet flows, firewall rules, and system permissions confidently.',
        suggestedResource: 'Analyze sample HTTP and DNS captures to trace suspicious patterns.',
      },
      {
        skill: 'Authentication & Security',
        requiredProficiency: 86,
        importance: 'Core',
        whyItMatters: 'Auditing OWASP flaws, session handling, SQL injection, and least privilege.',
        suggestedResource: 'Complete an app security checklist on one of your own web projects.',
      },
      {
        skill: 'Monitoring & Logging',
        requiredProficiency: 78,
        importance: 'Core',
        whyItMatters: 'Correlating alerts and authentication logs during investigations.',
        suggestedResource: 'Write structured audit log rules to flag repeated failed sign-ins.',
      },
      {
        skill: 'Python',
        requiredProficiency: 68,
        importance: 'Important',
        whyItMatters: 'Automates log parsing, triage checks, and repetitive security audits.',
        suggestedResource: 'Script an automated scan that parses auth log timestamps and anomalies.',
      },
      {
        skill: 'Cloud Platforms',
        requiredProficiency: 70,
        importance: 'Important',
        whyItMatters: 'Securing IAM roles, buckets, secrets, and network boundaries.',
        suggestedResource: 'Review IAM least-privilege policies for a sample multi-tier app.',
      },
      {
        skill: 'SQL',
        requiredProficiency: 62,
        importance: 'Bonus',
        whyItMatters: 'Querying event warehouses and verifying parameterized query safety.',
        suggestedResource: 'Practice spotting and fixing string-interpolated SQL statements.',
      },
    ],
  },
];
