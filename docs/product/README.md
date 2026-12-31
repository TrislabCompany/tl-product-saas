# What a new SaaS product can do

This page says what the starter's users can do on the first day. It is for people who use, sell or decide about a product made from it. A product rewrites this page for itself. Every pull request that changes what a user can see updates it. How it works is in [the other pages](../modules.md).

The starter can be deployed to the Trislab sandbox to show it, with demo data only. A product made from it keeps only the features it chooses.

## What it is

A product that serves many customer organisations from one installation. Each has its own space (a *tenant*) that no other can see. It comes with two apps:

- the **dashboard**, where a customer's people work;
- the **admin console**, where the product's own staff (product admins) run the service.

Both are in English and Slovenian.

## Who uses it

| Role | What they do |
| --- | --- |
| Product admin | Creates and manages tenants, plans and invoices in the admin console |
| Tenant admin | Runs one organisation: people, roles, sign-in rules, look and keys |
| User | Works in the dashboard with what their role allows |

## For everyone who signs in

- Sign in with e-mail and password, with an optional code from an authenticator app, or with single sign-on when it is set up.
- Join by invitation; reset a forgotten password by e-mail.
- Switch between organisations when an account belongs to several.
- Change their own name, photo and password, and end their sessions on other devices.
- Set the dashboard's look for themselves: light or dark, accent colour, font and density.
- Get notifications in the app.

## The dashboard

| Area | What a user can do |
| --- | --- |
| Overview | See the organisation at a glance |
| My files | Upload, download, keep private or share inside the organisation |
| Users, roles, groups | Invite people and decide what each may do |
| Sessions and sign-in policy | See who is signed in and end a session; require single sign-on |
| API keys | Make keys for other systems that call the product |
| Branding | Set the organisation's colours and logo (the logo as a web address) |
| Subscription, invoices, wallet | See the plan, what is used against its limits and the invoices; ask for a top-up of the prepaid WhatsApp balance |
| Audit trail and live activity | See who did what |
| Trash | Restore deleted records |
| Health | See whether the service's parts are working |

## Business features

| Feature | What a user can do | Status |
| --- | --- | --- |
| Invoices and quotes | List documents, make a draft with one line, issue it, mark it paid, print it. An issued document cannot be changed. Slovenian tax rules are included | Partly built: customers and items cannot be added on a screen (the demo organisations have some) |
| People and companies | Keep a register with search and duplicate warnings, and mark who must not be contacted | Built |
| Notification settings | Choose which events arrive by e-mail or in the app | Not built: the screen is empty |

## Examples to copy

Three sample features show developers how to build one. A product normally removes them.

| Sample | What a user can do |
| --- | --- |
| Product catalog | Keep products, brands and categories, with images and search |
| Tickets | Open support tickets and comment on them |
| Chat | Send direct messages, use channels, reply in threads, react and mention people |

## The admin console

- **Tenants:** create one (it sets itself up), deactivate it, renew it or change its plan, or correct its end date.
- **Help for a customer:** invite a member in their name, give an organisation its admin back, or ask a user for read-only access to their account, which the user must approve. Each is recorded.
- **Accounts:** lock and unlock an account.
- **Billing:** plans and their limits, invoices (issue, mark paid, cancel) and top-up requests. **There is no online payment.**
- **Operations:** users and roles of the product's staff, the audit trail, webhooks and health.
