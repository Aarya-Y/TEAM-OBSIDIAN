#!/usr/bin/env node
/**
 * Enterprise Workforce Dataset Generator
 * --------------------------------------
 * Builds a realistic employee + assignment dataset for a large IT company.
 *
 *   employees.json    one record per employee (schema unchanged)
 *   assignments.json  urgent-task assignment & swap history (schema unchanged)
 *
 * Usage:
 *   node generate-db.js                         → 30,000 employees, ~300 tasks, seed 20261208
 *   node generate-db.js 10000                   → 10,000 employees
 *   node generate-db.js 30000 400 42            → 30,000 employees, 400 tasks, seed 42
 *   node generate-db.js 30000 --out ./data      → write the files to ./data
 *   node generate-db.js 2000 --pretty           → indented JSON (default is compact above 5,000 rows)
 *
 * The same seed always produces identical data. No npm packages are needed (Node 14+).
 * The script can also be required: const { generate, validate, DEPARTMENTS } = require('./generate-db');
 */
'use strict';

const fs = require('fs');
const path = require('path');

// ============================================================================
// Catalog: departments, job titles, skills and projects
// ============================================================================
const HR_DEPARTMENT = 'Human Resources & Operations';

const DEPARTMENTS = [
  {
    name: 'Software Development', weight: 22,
    titles: ['Software Engineer', 'Frontend Developer', 'Backend Developer', 'Full Stack Developer',
      'API Integration Engineer', 'Embedded Software Engineer', 'Legacy Systems Developer'],
    skills: ['JavaScript', 'TypeScript', 'React', 'Angular', 'Vue.js', 'Next.js', 'Node.js', 'Express', 'Java',
      'Spring Boot', 'Python', 'Django', 'FastAPI', 'C#', '.NET', 'Go', 'C++', 'Rust', 'PHP', 'Ruby on Rails',
      'Kotlin', 'SQL', 'MongoDB', 'REST APIs', 'GraphQL', 'gRPC', 'Microservices', 'HTML', 'CSS', 'Git', 'COBOL'],
    projects: ['Payment Gateway', 'Customer Portal', 'Billing System', 'Checkout Revamp', 'Loyalty Program',
      'Order Management', 'Notification Service', 'Partner API', 'Mainframe Modernisation'],
  },
  {
    name: 'Cloud, DevOps & Networking', weight: 10,
    titles: ['Cloud Engineer', 'Cloud Architect', 'DevOps Engineer', 'Site Reliability Engineer', 'System Administrator',
      'Network Engineer', 'Linux Administrator', 'Release Manager'],
    skills: ['AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'Helm', 'OpenShift', 'Terraform', 'Ansible', 'Linux',
      'Windows Server', 'VMware', 'Networking', 'DNS & Firewalls', 'Load Balancing', 'Jenkins', 'GitHub Actions',
      'Azure DevOps', 'CI/CD', 'Prometheus', 'Grafana', 'Nginx', 'Bash', 'PowerShell', 'Python'],
    projects: ['Cloud Migration', 'Kubernetes Rollout', 'CI/CD Pipeline Upgrade', 'Disaster Recovery Setup',
      'Cloud Cost Optimisation', 'Infra Monitoring', 'Data Centre Exit', 'Network Refresh'],
  },
  {
    name: 'Database & Storage', weight: 5,
    titles: ['Database Administrator (DBA)', 'Senior DBA', 'Database Architect', 'SQL Developer', 'NoSQL Specialist'],
    skills: ['Database Administration', 'PostgreSQL', 'MySQL', 'Oracle DB', 'Microsoft SQL Server', 'MongoDB', 'Redis',
      'Cassandra', 'Elasticsearch', 'Backup & Recovery', 'Query Tuning', 'Data Modelling', 'Replication & HA', 'SQL', 'PL/SQL'],
    projects: ['Oracle to PostgreSQL Migration', 'Database Consolidation', 'Backup Modernisation',
      'Query Performance Sprint', 'High Availability Setup', 'Data Archival'],
  },
  {
    name: 'Data, AI & Analytics', weight: 9,
    titles: ['Data Analyst', 'Data Engineer', 'Data Scientist', 'BI Developer', 'ML Engineer', 'ETL Developer'],
    skills: ['Python', 'R', 'SQL', 'Power BI', 'Tableau', 'Excel', 'Spark', 'Hadoop', 'Kafka', 'Airflow', 'dbt',
      'Databricks', 'Machine Learning', 'Deep Learning', 'TensorFlow', 'PyTorch', 'NLP', 'Computer Vision', 'LLMs',
      'MLOps', 'Statistics', 'Pandas', 'Snowflake', 'BigQuery'],
    projects: ['Sales Dashboard', 'Customer Churn Model', 'Data Lake Build', 'Fraud Detection', 'Demand Forecasting',
      'Reporting Automation', 'GenAI Assistant', 'Recommendation Engine'],
  },
  {
    name: 'Quality Assurance', weight: 9,
    titles: ['QA Engineer', 'Automation Tester', 'Performance Tester', 'SDET', 'QA Lead'],
    skills: ['Selenium', 'Cypress', 'Playwright', 'Appium', 'Jest', 'TestNG', 'Cucumber (BDD)', 'Postman', 'JMeter',
      'LoadRunner', 'Manual Testing', 'API Testing', 'Security Testing', 'Accessibility Testing', 'SQL', 'Java', 'JIRA'],
    projects: ['Regression Automation', 'Payment Gateway Testing', 'Load Testing Programme', 'Mobile App QA',
      'Release Certification', 'API Test Suite'],
  },
  {
    name: 'Mobile Apps', weight: 5,
    titles: ['Android Developer', 'iOS Developer', 'Flutter Developer', 'React Native Developer'],
    skills: ['Kotlin', 'Java', 'Jetpack Compose', 'Swift', 'SwiftUI', 'Objective-C', 'Flutter', 'Dart', 'React Native',
      'Firebase', 'Mobile CI/CD', 'App Store Release', 'REST APIs'],
    projects: ['Mobile Banking App', 'Field Service App', 'Shopping App Redesign', 'Push Notification Revamp', 'Offline Sync'],
  },
  {
    name: 'Cybersecurity & Compliance', weight: 5,
    titles: ['Security Analyst', 'Security Engineer', 'SOC Analyst', 'Penetration Tester', 'IAM Specialist', 'Compliance Officer'],
    skills: ['Network Security', 'SIEM', 'Splunk', 'Penetration Testing', 'IAM', 'ISO 27001', 'SOC 2', 'GDPR',
      'Vulnerability Assessment', 'Firewalls', 'Cloud Security', 'Incident Response', 'Threat Modelling', 'OWASP',
      'DevSecOps', 'Python'],
    projects: ['ISO 27001 Audit', 'SOC Setup', 'Zero Trust Rollout', 'Vulnerability Remediation', 'IAM Clean-up', 'SOC 2 Readiness'],
  },
  {
    name: 'UI/UX & Content', weight: 4,
    titles: ['UI/UX Designer', 'Product Designer', 'UX Researcher', 'Technical Writer', 'Accessibility Specialist'],
    skills: ['Figma', 'Adobe XD', 'Sketch', 'Photoshop', 'Illustrator', 'Prototyping', 'User Research', 'Wireframing',
      'Interaction Design', 'Design Systems', 'HTML', 'CSS', 'Accessibility (WCAG)', 'Technical Documentation', 'Content Strategy'],
    projects: ['Design System 2.0', 'Customer Portal', 'Onboarding Flow Redesign', 'Accessibility Audit',
      'Developer Docs Portal', 'Mobile Banking App'],
  },
  {
    name: 'Product, ERP & Business', weight: 6,
    titles: ['Product Manager', 'Project Manager', 'Business Analyst', 'Scrum Master', 'ERP / SAP Consultant', 'Salesforce Developer'],
    skills: ['Agile', 'Scrum', 'Kanban', 'JIRA', 'Confluence', 'Requirement Analysis', 'Stakeholder Management',
      'Roadmapping', 'Product Analytics', 'SAP', 'SAP S/4HANA', 'SAP ABAP', 'Oracle EBS', 'Microsoft Dynamics',
      'Salesforce', 'Salesforce Apex', 'ServiceNow Development', 'SQL'],
    projects: ['Checkout Revamp', 'Loyalty Program', 'SAP S/4HANA Upgrade', 'Salesforce CRM Rollout',
      'Partner API', 'Order Management'],
  },
  {
    name: 'Customer Support & IT Helpdesk', weight: 7,
    titles: ['Support Engineer', 'L1/L2 IT Helpdesk', 'Technical Support Executive', 'Customer Success Executive', 'Incident Manager'],
    skills: ['Zendesk', 'Freshdesk', 'ServiceNow', 'ITIL', 'Incident Management', 'Active Directory', 'Microsoft 365',
      'Remote Desktop Support', 'Hardware Troubleshooting', 'SQL', 'Troubleshooting', 'Communication', 'CRM', 'Ticketing', 'Excel'],
    projects: ['Support Ticket Backlog', 'Customer Onboarding', 'Knowledge Base Revamp', 'Escalation Desk', 'Laptop Refresh'],
  },
  {
    name: 'Enterprise Architecture', weight: 2,
    titles: ['Solution Architect', 'Enterprise Architect', 'Technical Architect', 'Integration Architect'],
    skills: ['Solution Architecture', 'System Design', 'Microservices', 'Event-Driven Architecture', 'API Design',
      'Cloud Architecture', 'TOGAF', 'Domain-Driven Design', 'Integration Patterns', 'MuleSoft', 'AWS', 'Azure'],
    projects: ['Target Architecture 2027', 'Integration Platform', 'Microservices Blueprint', 'Cloud Landing Zone'],
  },
  {
    name: 'Embedded & IoT', weight: 3,
    titles: ['Embedded Systems Engineer', 'Firmware Engineer', 'IoT Engineer', 'Hardware Validation Engineer'],
    skills: ['Embedded C', 'C++', 'RTOS', 'Microcontrollers', 'Embedded Linux', 'Device Drivers', 'MQTT',
      'IoT Protocols', 'CAN Bus', 'PCB Debugging', 'Python', 'Yocto'],
    projects: ['Smart Meter Firmware', 'Connected Device Platform', 'Medical Device Validation', 'Telematics Gateway'],
  },
  {
    name: 'Delivery & PMO', weight: 4,
    titles: ['Delivery Manager', 'Program Manager', 'PMO Analyst', 'Resource Coordinator'],
    skills: ['Project Management', 'PMP', 'PRINCE2', 'Risk Management', 'Resource Planning', 'Budget Tracking',
      'MS Project', 'Agile', 'Stakeholder Management', 'Excel', 'Communication'],
    projects: ['Client Delivery Governance', 'Programme Reporting', 'Resource Forecasting', 'Delivery Excellence'],
  },
  {
    name: 'Sales & Pre-sales', weight: 3,
    titles: ['Pre-sales Consultant', 'Account Manager', 'Business Development Executive', 'Bid Manager'],
    skills: ['Solution Selling', 'RFP Responses', 'Account Management', 'Negotiation', 'Presentation Skills',
      'Market Research', 'CRM', 'Salesforce', 'Proposal Writing', 'Communication'],
    projects: ['Banking RFP', 'Key Account Growth', 'Partner Programme', 'Proposal Factory'],
  },
  {
    name: 'Finance & Administration', weight: 2,
    titles: ['Financial Analyst', 'Accounts Executive', 'Procurement Executive', 'Admin Executive', 'Payroll Specialist'],
    skills: ['Accounting', 'Tally', 'SAP FICO', 'Financial Reporting', 'GST & Taxation', 'Budgeting', 'Procurement',
      'Vendor Management', 'Payroll Processing', 'Excel'],
    projects: ['Year-end Close', 'Vendor Consolidation', 'GST Audit', 'Cost Control Drive'],
  },
  {
    name: 'Learning & Development', weight: 1.5,
    titles: ['Corporate Trainer', 'L&D Specialist', 'Instructional Designer', 'Technical Trainer'],
    skills: ['Training Delivery', 'Instructional Design', 'LMS Administration', 'Curriculum Development',
      'Content Strategy', 'Communication', 'Presentation Skills', 'Python', 'Java'],
    projects: ['Fresher Bootcamp', 'Cloud Certification Drive', 'Leadership Programme', 'LMS Migration'],
  },
  {
    name: HR_DEPARTMENT, weight: 2, accountRole: 'hr',
    titles: ['HR Executive', 'HR Generalist', 'Talent Acquisition Specialist', 'HR Manager', 'Resource Manager'],
    skills: ['Recruitment', 'Onboarding', 'Zoho People', 'Payroll Coordination', 'Employee Engagement',
      'Performance Management', 'HR Policies', 'Workforce Planning', 'Labour Law Compliance', 'HR Analytics', 'Excel'],
    projects: ['Campus Recruitment Drive', 'Annual Appraisal Cycle', 'HRMS Rollout', 'Employee Engagement Survey', 'Bench Management'],
  },
];

const ALL_SKILLS = [...new Set(DEPARTMENTS.flatMap((d) => d.skills))].sort((a, b) => a.localeCompare(b));
const DEPARTMENT_NAMES = DEPARTMENTS.map((d) => d.name);
const DEPT_BY_NAME = Object.fromEntries(DEPARTMENTS.map((d) => [d.name, d]));

const LOCATIONS = ['Chennai', 'Bengaluru', 'Hyderabad', 'Pune', 'Mumbai', 'Coimbatore', 'Noida', 'Kochi', 'Delhi NCR', 'Remote'];
const LOCATION_WEIGHTS = [22, 20, 13, 10, 7, 5, 5, 4, 6, 8];
const SHIFTS = ['IST (Day)', 'UK', 'US', 'APAC'];
const SHIFT_WEIGHTS = [62, 16, 14, 8];

const FIRST_NAMES = [
  'Arjun', 'Priya', 'Karthik', 'Divya', 'Rahul', 'Ananya', 'Vignesh', 'Lakshmi', 'Suresh', 'Meena', 'Aditya', 'Sneha',
  'Ramesh', 'Kavya', 'Pradeep', 'Swathi', 'Vikram', 'Deepika', 'Sanjay', 'Pooja', 'Harish', 'Nithya', 'Ashwin', 'Revathi',
  'Manoj', 'Shalini', 'Gokul', 'Keerthana', 'Naveen', 'Janani', 'Rohit', 'Aishwarya', 'Siddharth', 'Bhavana', 'Abhishek',
  'Sowmya', 'Prakash', 'Gayathri', 'Dinesh', 'Harini', 'Varun', 'Nandhini', 'Ajay', 'Ishita', 'Kiran', 'Madhu', 'Surya',
  'Anjali', 'Balaji', 'Sangeetha', 'Amit', 'Neha', 'Vivek', 'Ritu', 'Gautham', 'Archana', 'Saravanan', 'Pavithra', 'Mohan',
  'Sindhu', 'Rajesh', 'Shruthi', 'Arvind', 'Vaishnavi', 'Hari', 'Monica', 'Yash', 'Tanvi', 'Farhan', 'Ayesha', 'Joseph',
  'Mary', 'Imran', 'Fathima', 'Ravi', 'Uma', 'Sathish', 'Preethi', 'Nikhil', 'Akshaya', 'Rohan', 'Simran', 'Kunal',
  'Sakshi', 'Manish', 'Riya', 'Tarun', 'Megha', 'Deepak', 'Asha', 'Sameer', 'Zoya', 'Anand', 'Lavanya', 'Vinay', 'Jyothi',
];
const LAST_NAMES = [
  'Kumar', 'Nair', 'Iyer', 'Reddy', 'Sharma', 'Menon', 'Pillai', 'Rao', 'Krishnan', 'Subramanian', 'Raman', 'Srinivasan',
  'Patel', 'Gupta', 'Verma', 'Singh', 'Joshi', 'Mehta', 'Chandran', 'Natarajan', 'Shankar', 'Balasubramanian', 'Venkatesh',
  'Ganesan', 'Murugan', 'Rajan', 'Mohan', 'Das', 'Bose', 'Mukherjee', 'Kulkarni', 'Deshpande', 'Hegde', 'Shetty',
  'Varghese', 'Thomas', 'Fernandes', 'Khan', 'Ahmed', 'Sheikh', 'Rajendran', 'Sundaram', 'Arumugam', 'Selvam', 'Prasad',
  'Mishra', 'Agarwal', 'Bhat', 'Kamath', 'Jain', 'Chatterjee', 'Banerjee', 'Saxena', 'Malhotra', 'Kapoor', 'Naidu',
];

const TASK_PREFIX = ['Urgent', 'Critical', 'Priority', 'Hotfix:', 'Fast-track'];
const TASK_SUFFIX = ['Fix', 'Release', 'Bug Bash', 'Migration', 'Support', 'Audit', 'Rollout', 'Integration', 'Go-Live', 'Escalation'];

// Pinned demo accounts — kept stable for every frontend that uses this data.
const PINNED_IDS = ['EMP-00001', 'EMP-00002', 'EMP-00003'];

// ============================================================================
// Helpers
// ============================================================================
const DAY = 24 * 60 * 60 * 1000;
const YEAR = 365.25 * DAY;
const pad = (n, len) => String(n).padStart(len, '0');
const isoDate = (d) => d.toISOString().slice(0, 10);
const isoDateTime = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

function availabilityFor(workload) {
  if (workload === 0) return 'Available';
  if (workload < 80) return 'Partially Busy';
  return 'Fully Occupied';
}

/** Minimum experience a title implies (titles with built-in seniority only go to experienced people). */
function minExperienceFor(title) {
  if (/\b(Principal|Head)\b/.test(title)) return 14;
  if (/\b(Architect|Lead)\b/.test(title)) return 8;
  if (/\bSenior\b/.test(title)) return 6;
  if (/\b(Manager)\b/.test(title)) return 5;
  if (/\b(Officer|Scrum Master|Consultant)\b/.test(title)) return 3;
  return 0;
}
const HAS_SENIORITY = /\b(Senior|Lead|Principal|Head|Architect|Manager|Officer)\b|L1\/L2/;

function seniorityPrefix(years) {
  if (years <= 2) return 'Junior ';
  if (years <= 5) return ''; // mid-level: the plain title reads naturally ("Data Engineer")
  if (years <= 9) return 'Senior ';
  if (years <= 13) return 'Lead ';
  return 'Principal ';
}

function makeRng(seed) {
  let a = seed >>> 0;
  const rand = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const shuffle = (arr) => {
    const c = [...arr];
    for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
    return c;
  };
  const weightedIndex = (weights) => {
    const total = weights.reduce((s, w) => s + w, 0);
    let r = rand() * total;
    for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) < 0) return i;
    return weights.length - 1;
  };
  // items: [[value | () => value, weight], ...]
  const weighted = (items) => {
    const v = items[weightedIndex(items.map((x) => x[1]))][0];
    return typeof v === 'function' ? v() : v;
  };
  const randomDate = (from, to) => new Date(from.getTime() + rand() * (to.getTime() - from.getTime()));
  return { rand, randInt, pick, shuffle, weighted, weightedIndex, randomDate };
}

// ============================================================================
// Generator
// ============================================================================
/**
 * @param {object} opts
 * @param {number} [opts.count=30000]  number of employees
 * @param {number} [opts.tasks]        number of urgent tasks (default: 1 per 100 employees, min 50)
 * @param {number} [opts.seed=20261208]
 * @param {Date}   [opts.now]          reference "today" (fixed by default so output is repeatable)
 */
function generate({ count = 30000, tasks, seed = 20261208, now = new Date('2026-12-08T14:45:00Z') } = {}) {
  if (!Number.isInteger(count) || count < 3) throw new Error('Employee count must be a whole number of at least 3.');
  const taskTarget = Number.isInteger(tasks) ? tasks : Math.max(50, Math.round(count / 100));
  const R = makeRng(seed);
  const companyStart = new Date('2008-01-01T00:00:00Z');
  const usedPhones = new Set(['9876543210']);
  const uniquePhone = () => {
    let d;
    do { d = String(R.randInt(6, 9)) + pad(R.randInt(0, 999999999), 9); } while (usedPhones.has(d));
    usedPhones.add(d);
    return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  };
  // Rotating "first skill" per department and workload band guarantees every skill
  // appears among free AND busy people, not just by chance.
  const rotation = new Map();
  const nextRotated = (dept, band) => {
    const key = `${dept.name}|${band}`;
    const i = rotation.get(key) || 0;
    rotation.set(key, i + 1);
    return dept.skills[i % dept.skills.length];
  };

  const employees = [];
  for (let n = 1; n <= count; n++) {
    const dept = DEPARTMENTS[R.weightedIndex(DEPARTMENTS.map((d) => d.weight))];
    const first = R.pick(FIRST_NAMES);
    const last = R.pick(LAST_NAMES);
    let experienceYears = R.weighted([
      [() => R.randInt(0, 2), 22], [() => R.randInt(3, 5), 28], [() => R.randInt(6, 9), 26],
      [() => R.randInt(10, 13), 15], [() => R.randInt(14, 18), 9],
    ]);
    // Departments whose every title is senior (e.g. Enterprise Architecture) only hire experienced people.
    const deptMinExp = Math.min(...dept.titles.map(minExperienceFor));
    if (experienceYears < deptMinExp) experienceYears = Math.min(18, deptMinExp + R.randInt(0, 6));

    const eligibleTitles = dept.titles.filter((t) => minExperienceFor(t) <= experienceYears);
    const baseTitle = R.pick(eligibleTitles);
    const jobTitle = dept.accountRole === 'hr' || HAS_SENIORITY.test(baseTitle)
      ? baseTitle
      : seniorityPrefix(experienceYears) + baseTitle;

    const currentWorkload = R.weighted([[0, 25], [() => R.randInt(2, 15) * 5, 50], [() => R.randInt(16, 20) * 5, 25]]);
    const band = currentWorkload >= 80 ? 'busy' : 'free';

    const skillCount = R.randInt(2, Math.min(6, dept.skills.length));
    const firstSkill = nextRotated(dept, band);
    const skills = [firstSkill, ...R.shuffle(dept.skills.filter((s) => s !== firstSkill)).slice(0, skillCount - 1)];

    const earliest = new Date(Math.max(companyStart.getTime(), now.getTime() - Math.max(experienceYears, 0.9) * YEAR));
    const joined = R.randomDate(earliest, new Date(now.getTime() - 14 * DAY));
    const updated = R.randomDate(new Date(Math.max(joined.getTime(), now.getTime() - 60 * DAY)), now);

    // 60% uniform across 3.0–5.0 (so both ends occur), 40% clustered around 4.0
    const x = R.rand() < 0.6 ? R.rand() : (R.rand() + R.rand()) / 2;
    const performanceRating = Math.round((3 + x * 2) * 10) / 10;

    employees.push({
      id: `EMP-${pad(n, 5)}`,
      name: `${first} ${last}`,
      email: `${first.toLowerCase()}${pad(n, 3)}@company.com`,
      password: dept.accountRole === 'hr' ? 'hr@123' : 'pass123',
      phone: uniquePhone(),
      accountRole: dept.accountRole || 'employee',
      jobTitle,
      department: dept.name,
      skills,
      experienceYears,
      currentWorkload,
      availabilityStatus: availabilityFor(currentWorkload),
      activeProject: currentWorkload === 0 ? null : R.pick(dept.projects),
      location: LOCATIONS[R.weightedIndex(LOCATION_WEIGHTS)],
      shift: SHIFTS[R.weightedIndex(SHIFT_WEIGHTS)],
      managerName: null,
      performanceRating,
      joinedDate: isoDate(joined),
      updatedAt: isoDateTime(updated),
    });
  }

  // ---- pinned demo records ---------------------------------------------------
  Object.assign(employees[0], {
    name: 'Arjun Kumar', email: 'arjun001@company.com', password: 'pass123', phone: '+91 98765 43210',
    accountRole: 'employee', jobTitle: 'Software Engineer', department: 'Cloud, DevOps & Networking',
    skills: ['React', 'Node.js', 'SQL'], experienceYears: 4, currentWorkload: 60, availabilityStatus: 'Partially Busy',
    activeProject: 'Payment Gateway', location: 'Chennai', shift: 'IST (Day)', managerName: 'Priya Nair',
    performanceRating: 4.3, joinedDate: '2022-06-15', updatedAt: '2026-12-08T14:45:00Z',
  });
  Object.assign(employees[1], {
    name: 'Priya Nair', email: 'priya002@company.com', password: 'pass123', accountRole: 'employee',
    jobTitle: 'Lead Cloud Engineer', department: 'Cloud, DevOps & Networking',
    skills: ['AWS', 'Kubernetes', 'Terraform', 'Docker', 'CI/CD'], experienceYears: 12, currentWorkload: 70,
    availabilityStatus: 'Partially Busy', activeProject: 'Cloud Migration', location: 'Chennai', shift: 'IST (Day)',
    joinedDate: '2016-03-01',
  });
  Object.assign(employees[2], {
    name: 'Kavya Raghavan', email: 'hr_admin@company.com', password: 'admin123', accountRole: 'hr',
    jobTitle: 'HR Manager', department: HR_DEPARTMENT,
    skills: ['Recruitment', 'Performance Management', 'HR Policies', 'Zoho People'], experienceYears: 9,
    currentWorkload: 50, availabilityStatus: 'Partially Busy', activeProject: 'Annual Appraisal Cycle',
    location: 'Chennai', shift: 'IST (Day)', joinedDate: '2018-07-02',
  });
  const pinned = new Set(PINNED_IDS);
  const byId = new Map(employees.map((e) => [e.id, e]));

  // ---- reporting managers: a senior (10+ yrs) colleague in the same department --
  const seniors = {};
  for (const e of employees) if (e.experienceYears >= 10) (seniors[e.department] ||= []).push(e.name);
  const allSeniors = Object.values(seniors).flat();
  for (const e of employees) {
    if (e.managerName) continue;
    const pool = (seniors[e.department] || allSeniors).filter((nm) => nm !== e.name);
    e.managerName = R.pick(pool.length ? pool : allSeniors);
  }

  // ---- assignments: simulated in date order so workloads stay consistent -------
  const hrEmails = employees.filter((e) => e.accountRole === 'hr').map((e) => e.email);
  const taskDepts = DEPARTMENTS.filter((d) => !d.accountRole);
  const assignable = employees.filter((e) => e.accountRole === 'employee' && !pinned.has(e.id));
  const byDept = new Map();
  for (const e of assignable) (byDept.get(e.department) || byDept.set(e.department, []).get(e.department)).push(e);
  const onTask = new Set(); // people already carrying an urgent task (never swapped away from it)

  const times = Array.from({ length: taskTarget }, () => R.randomDate(new Date(now.getTime() - 90 * DAY), now)).sort((a, b) => a - b);
  const assignments = [];
  let seq = 1001;

  for (const when of times) {
    const dept = taskDepts[R.weightedIndex(taskDepts.map((d) => d.weight))];
    const requiredSkills = R.shuffle(dept.skills).slice(0, R.randInt(1, 3));
    const workloadAdded = R.pick([20, 25, 30, 40, 50]);
    const headcount = R.weighted([[1, 30], [2, 38], [3, 22], [4, 10]]);
    const taskName = `${R.pick(TASK_PREFIX)} ${R.pick(dept.projects)} ${R.pick(TASK_SUFFIX)}`;
    const createdAt = isoDateTime(when);
    const day = isoDate(when);

    const scored = [];
    for (const e of assignable) {
      if (e.joinedDate > day) continue;
      let score = 0;
      for (const s of requiredSkills) if (e.skills.includes(s)) score++;
      if (score) scored.push({ e, score });
    }
    scored.sort((a, b) => b.score - a.score || a.e.currentWorkload - b.e.currentWorkload);
    const free = scored.filter((c) => c.e.currentWorkload + workloadAdded <= 100);
    const busy = scored.filter((c) => c.e.currentWorkload + workloadAdded > 100 && !onTask.has(c.e.id));

    const assigned = [];
    const replacements = [];
    const touched = new Set();

    const trySwap = (worker) => {
      const fromProject = worker.activeProject;
      const oldLoad = worker.currentWorkload;
      const pool = (byDept.get(worker.department) || []).filter((b) => b !== worker && !touched.has(b.id) &&
        b.joinedDate <= day && b.currentWorkload + oldLoad <= 100 && b.skills.some((s) => worker.skills.includes(s)));
      if (!pool.length) return false;
      pool.sort((a, b) => a.currentWorkload - b.currentWorkload);
      const backfill = R.pick(pool.slice(0, 5));
      backfill.currentWorkload += oldLoad;
      if (!backfill.activeProject) backfill.activeProject = fromProject;
      worker.currentWorkload = workloadAdded;
      worker.activeProject = taskName;
      replacements.push({ fromProject, replacedId: worker.id, backfillId: backfill.id });
      assigned.push(worker.id);
      touched.add(worker.id); touched.add(backfill.id);
      return true;
    };

    // ~1 in 4 urgent tasks needs a specific busy expert who is swapped off their project
    if (busy.length && R.rand() < 0.25) {
      const top = busy.filter((c) => c.score === busy[0].score).slice(0, 10);
      trySwap(R.pick(top).e);
    }
    const topFree = R.shuffle(free.slice(0, Math.max(10, headcount * 3))).sort((a, b) => b.score - a.score);
    for (const { e } of topFree) {
      if (assigned.length >= headcount) break;
      if (touched.has(e.id)) continue;
      e.currentWorkload += workloadAdded;
      e.activeProject = taskName;
      assigned.push(e.id);
      touched.add(e.id);
    }
    for (const { e } of busy) {
      if (assigned.length >= headcount) break;
      if (!touched.has(e.id)) trySwap(e);
    }
    if (!assigned.length) continue;

    for (const id of assigned) onTask.add(id);
    for (const id of touched) {
      const e = byId.get(id);
      e.availabilityStatus = availabilityFor(e.currentWorkload);
      if (createdAt > e.updatedAt) e.updatedAt = createdAt;
    }
    assignments.push({
      taskId: `TASK-${seq++}`,
      taskName,
      requiredSkills,
      workloadAdded,
      assignedEmployeeIds: assigned,
      replacements,
      createdBy: R.rand() < 0.6 ? 'hr_admin@company.com' : R.pick(hrEmails),
      createdAt,
    });
  }

  return { employees, assignments };
}

// ============================================================================
// Validation — returns a list of problems (empty = valid)
// ============================================================================
function validate(employees, assignments, { coverage = employees.length >= 5000 } = {}) {
  const errors = [];
  const ids = new Set();
  const emails = new Set();
  const phones = new Set();
  const pinned = new Set(PINNED_IDS);
  const FIELDS = ['id', 'name', 'email', 'password', 'phone', 'accountRole', 'jobTitle', 'department', 'skills',
    'experienceYears', 'currentWorkload', 'availabilityStatus', 'activeProject', 'location', 'shift', 'managerName',
    'performanceRating', 'joinedDate', 'updatedAt'];
  const taskLoad = new Map();
  for (const a of assignments) for (const id of a.assignedEmployeeIds) taskLoad.set(id, (taskLoad.get(id) || 0) + a.workloadAdded);

  for (const e of employees) {
    const keys = Object.keys(e);
    if (keys.join() !== FIELDS.join()) errors.push(`${e.id} fields differ from the schema`);
    if (ids.has(e.id)) errors.push(`Duplicate id ${e.id}`);
    if (emails.has(e.email)) errors.push(`Duplicate email ${e.email}`);
    if (phones.has(e.phone)) errors.push(`Duplicate phone ${e.phone}`);
    ids.add(e.id); emails.add(e.email); phones.add(e.phone);
    const dept = DEPT_BY_NAME[e.department];
    if (!dept) errors.push(`${e.id} unknown department ${e.department}`);
    if (!Number.isInteger(e.currentWorkload) || e.currentWorkload < 0 || e.currentWorkload > 100) errors.push(`${e.id} workload ${e.currentWorkload}`);
    if (e.availabilityStatus !== availabilityFor(e.currentWorkload)) errors.push(`${e.id} status does not match workload`);
    if ((e.currentWorkload === 0) !== (e.activeProject === null)) errors.push(`${e.id} activeProject/workload mismatch`);
    if ((taskLoad.get(e.id) || 0) > e.currentWorkload) errors.push(`${e.id} task workload exceeds current workload`);
    if (e.skills.length < 2 || e.skills.length > 6) {
      if (!pinned.has(e.id)) errors.push(`${e.id} has ${e.skills.length} skills`);
    }
    if (dept && !pinned.has(e.id) && e.skills.some((s) => !dept.skills.includes(s))) errors.push(`${e.id} has a skill outside ${dept.name}`);
    if (!Number.isInteger(e.experienceYears) || e.experienceYears < 0 || e.experienceYears > 18) errors.push(`${e.id} experience ${e.experienceYears}`);
    if (e.performanceRating < 3 || e.performanceRating > 5) errors.push(`${e.id} rating ${e.performanceRating}`);
    if (!LOCATIONS.includes(e.location)) errors.push(`${e.id} location ${e.location}`);
    if (!SHIFTS.includes(e.shift)) errors.push(`${e.id} shift ${e.shift}`);
    if (!['employee', 'hr'].includes(e.accountRole)) errors.push(`${e.id} role ${e.accountRole}`);
    if ((e.accountRole === 'hr') !== (e.department === HR_DEPARTMENT)) errors.push(`${e.id} accountRole/department mismatch`);
    if (!e.managerName) errors.push(`${e.id} has no manager`);
  }
  for (const a of assignments) {
    for (const id of a.assignedEmployeeIds) if (!ids.has(id)) errors.push(`${a.taskId} unknown employee ${id}`);
    for (const r of a.replacements) {
      if (!ids.has(r.replacedId) || !ids.has(r.backfillId)) errors.push(`${a.taskId} bad replacement`);
      if (!a.assignedEmployeeIds.includes(r.replacedId)) errors.push(`${a.taskId} replaced worker not assigned`);
    }
    if (!emails.has(a.createdBy)) errors.push(`${a.taskId} createdBy unknown`);
    if (a.requiredSkills.some((s) => !ALL_SKILLS.includes(s))) errors.push(`${a.taskId} unknown required skill`);
  }
  if (coverage) {
    // Every skill must exist among available/partly-busy AND fully-occupied people.
    const free = new Map();
    const busy = new Map();
    for (const e of employees) for (const s of e.skills) {
      const m = e.currentWorkload >= 80 ? busy : free;
      m.set(s, (m.get(s) || 0) + 1);
    }
    for (const s of ALL_SKILLS) {
      if (!free.get(s)) errors.push(`Skill "${s}" has no employee with free capacity`);
      if (!busy.get(s)) errors.push(`Skill "${s}" has no fully occupied employee`);
    }
    for (const field of [['location', LOCATIONS], ['shift', SHIFTS]]) {
      const seen = new Set(employees.map((e) => e[field[0]]));
      for (const v of field[1]) if (!seen.has(v)) errors.push(`No employee with ${field[0]} "${v}"`);
    }
    const ratings = employees.map((e) => e.performanceRating);
    if (!ratings.includes(3) || !ratings.includes(5)) errors.push('Ratings do not cover the full 3.0–5.0 range');
    const exps = new Set(employees.map((e) => e.experienceYears));
    for (let y = 0; y <= 18; y++) if (!exps.has(y)) errors.push(`No employee with ${y} years of experience`);
  }
  return errors;
}

function summarise(employees, assignments) {
  const count = (fn) => employees.reduce((m, e) => { const k = fn(e); m[k] = (m[k] || 0) + 1; return m; }, {});
  return {
    employees: employees.length,
    assignments: assignments.length,
    swaps: assignments.filter((a) => a.replacements.length).length,
    skills: ALL_SKILLS.length,
    departments: DEPARTMENTS.length,
    byStatus: count((e) => e.availabilityStatus),
    byRole: count((e) => e.accountRole),
    byDepartment: count((e) => e.department),
    byLocation: count((e) => e.location),
    byShift: count((e) => e.shift),
  };
}

function writeFiles(dir, { employees, assignments }, { pretty = employees.length <= 5000 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const json = (v) => (pretty ? JSON.stringify(v, null, 2) : JSON.stringify(v));
  fs.writeFileSync(path.join(dir, 'employees.json'), json(employees));
  fs.writeFileSync(path.join(dir, 'assignments.json'), json(assignments));
}

module.exports = {
  DEPARTMENTS, DEPARTMENT_NAMES, ALL_SKILLS, LOCATIONS, SHIFTS, HR_DEPARTMENT, PINNED_IDS,
  availabilityFor, minExperienceFor, generate, validate, summarise, writeFiles,
};

// ============================================================================
// CLI
// ============================================================================
if (require.main === module) {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(name);
  const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const outIndex = args.indexOf('--out');
  const positional = args.filter((a, i) => !a.startsWith('--') && !(outIndex >= 0 && i === outIndex + 1));
  const count = positional[0] ? parseInt(positional[0], 10) : 30000;
  const tasks = positional[1] ? parseInt(positional[1], 10) : undefined;
  const seed = positional[2] ? parseInt(positional[2], 10) : 20261208;
  const outDir = path.resolve(option('--out') || __dirname);

  const started = Date.now();
  const data = generate({ count, tasks, seed });
  const errors = validate(data.employees, data.assignments);
  if (errors.length) {
    console.error(errors.slice(0, 25).join('\n'));
    console.error(`\n${errors.length} validation error(s) — files were not written.`);
    process.exit(1);
  }
  writeFiles(outDir, data, { pretty: flag('--pretty') ? true : undefined });
  const s = summarise(data.employees, data.assignments);
  console.log(`Employees:   ${s.employees.toLocaleString('en-IN')} across ${s.departments} departments, ${s.skills} distinct skills`);
  console.log(`Assignments: ${s.assignments} (with swaps: ${s.swaps})`);
  console.log('By status:  ', s.byStatus);
  console.log('By role:    ', s.byRole);
  console.log('By shift:   ', s.byShift);
  console.log(`Validation passed. Wrote employees.json and assignments.json to ${outDir} in ${Date.now() - started} ms.`);
}
