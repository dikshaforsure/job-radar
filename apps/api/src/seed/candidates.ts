/**
 * Candidate board slugs to probe on Greenhouse, Lever and Ashby. Many won't exist; the supply
 * check keeps only boards that respond, and records which ones have India fresher roles.
 * Indian startups, global companies with India engineering offices, and GCCs.
 */
export const CANDIDATE_SLUGS = [
  // Indian product companies and startups
  "razorpay", "razorpaysoftwareprivatelimited", "cred", "dreamplug", "meesho", "zomato", "eternal", "swiggy", "phonepe", "groww",
  "zerodha", "freshworks", "postman", "postmanlabs", "browserstack", "chargebee", "hasura", "druva", "innovaccer", "sprinklr",
  "sharechat", "mohalla", "dream11", "dreamsports", "inmobi", "glance", "unacademy", "upgrad", "physicswallah", "zepto",
  "blinkit", "licious", "urbancompany", "nykaa", "lenskart", "olacabs", "ola", "olaelectric", "krutrim", "rapido",
  "cars24", "spinny", "acko", "godigit", "policybazaar", "pbfintech", "paytm", "mpl", "mobilepremierleague", "games24x7",
  "slice", "sliceit", "jupiter", "jupitermoney", "fi", "epifi", "khatabook", "okcredit", "practo", "pharmeasy",
  "curefit", "cultfit", "delhivery", "shadowfax", "rebelfoods", "atherenergy", "ather", "juspay", "setu", "m2p",
  "m2pfintech", "perfios", "zeta", "zetasuite", "clevertap", "moengage", "whatfix", "leadsquared", "darwinbox", "keka",
  "zoho", "springworks", "smallcase", "INDmoney", "indmoney", "fampay", "cashfree", "cashfreepayments", "pinelabs", "paysense",
  "lendingkart", "navi", "bharatpe", "open", "openfinancial", "rupeek", "zolve", "stashfin", "kreditbee", "moneyview",
  "simplilearn", "scaler", "interviewbit", "codingninjas", "vedantu", "classplus", "eruditus", "emeritus", "toddle", "leap",
  "leapfinance", "yellowai", "yellow", "haptik", "observeai", "uniphore", "gupshup", "exotel", "ozonetel", "plivo",
  "lambdatest", "testsigma", "appsmith", "tooljet", "frappe", "erpnext", "zerodhatech", "fyle", "rocketlane", "chargebee",
  "atlan", "atlanhq", "hevodata", "hevo", "sarvam", "sarvamai", "krutrimai", "elevenlabs", "uptiq", "turing",
  "deepsource", "devrev", "kissflow", "zluri", "sprinto", "scrut", "signzy", "idfy", "hyperverge", "bureau",
  "nobroker", "housing", "magicbricks", "squareyards", "infra.market", "infra-market", "ofbusiness", "moglix", "udaan", "jumbotail",
  "dunzo", "bigbasket", "firstcry", "boat", "mamaearth", "honasa", "sugarcosmetics", "purplle", "bewakoof", "myntra",
  "flipkart", "cleartax", "clear", "tally", "instamojo", "zaggle", "pocketfm", "kukufm", "stage", "trell",
  // Global companies with India engineering offices / GCCs
  "stripe", "databricks", "coinbase", "cloudflare", "gitlab", "atlassian", "rubrik", "nutanix", "confluent", "mongodb",
  "elastic", "hashicorp", "twilio", "okta", "zscaler", "thoughtspot", "harness", "harnessinc", "rippling", "deel",
  "remote", "gojek", "grab", "airbnb", "uber", "doordash", "doordashusa", "instacart", "robinhood", "plaid",
  "brex", "ramp", "notion", "linear", "vercel", "supabase", "posthog", "retool", "replit", "openai",
  "anthropic", "figma", "canva", "miro", "intercom", "zendesk", "hubspot", "dropbox", "box", "asana",
  "datadog", "newrelic", "pagerduty", "sumologic", "snowflake", "cockroachlabs", "yugabyte", "redis", "couchbase", "neo4j",
  "sigmoid", "tredence", "fractal", "mathco", "themathcompany", "latentview", "tiger", "tigeranalytics", "quantiphi", "sigmoidanalytics",
  "wise", "transferwise", "revolut", "nium", "airwallex", "thoughtworks", "epam", "grammarly", "duolingo", "discord",
  "spotify", "netflix", "pinterest", "reddit", "lyft", "affirm", "chime", "sofi", "toast", "samsara",
];
