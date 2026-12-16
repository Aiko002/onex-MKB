# Resume fixtures

Fictional parsed resumes in the shape the client stores (`ParsedResume` in
`src/resumeStore.js`: `skills`, `titles` most recent first, `yearsExperience`,
`summary`, `experience`, `education`, plus `cvText`). Every name, email,
phone number and company ("Acme Payments", "Globex Commerce", ...) is made up;
`example.com` addresses only. No real person's data belongs here.

| File | Profile | Used for |
| --- | --- | --- |
| `sdet.json` | SDET, about 5 years: Selenium, Playwright, Java, Python, REST Assured, Postman, Jenkins, API testing; India | `test/jobmatch/` |
| `backend.json` | Backend, about 6 years: Java, Spring Boot, Kafka, PostgreSQL, AWS | `test/jobmatch/` |
| `data.json` | Data engineer, about 4 years: Python, SQL, Spark, Airflow, dbt, Snowflake | `test/jobmatch/` |
| `frontend.json` | Frontend, about 5 years: React, TypeScript | `test/jobmatch/` |
| `sales.json` | Account Executive, about 6 years: Salesforce, HubSpot, Outreach, Gong, MEDDIC; London | `test/jobmatch/` |
| `marketing.json` | Marketing Manager, about 5 years: SEO, Google Ads, paid social, Google Analytics, HubSpot; Toronto | `test/jobmatch/` |
| `finance.json` | Financial Analyst (FP&A), about 4 years: Excel, financial modeling, NetSuite, SQL, Power BI; Chicago | `test/jobmatch/` |
