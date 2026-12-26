import { Ping } from './ping'

const features = [
  { title: 'Capture anything', body: 'Type, paste or speak. Lumen keeps the thought and drops the clutter, so a note is ready to use the moment it lands.' },
  { title: 'Links itself up', body: 'Related notes find each other. Open one and the three you need next are already beside it.' },
  { title: 'Search that reads', body: 'Ask in plain words. “What did we decide about pricing?” finds the decision, not every page with the word.' },
  { title: 'Private by default', body: 'Your notes are yours: encrypted at rest, never used to train anything, and exported in one click.' },
  { title: 'Works offline', body: 'On a plane or a train, write as usual. Everything syncs the moment you’re back.' },
  { title: 'Shares cleanly', body: 'Send a page as a link anyone can read, with the parts you choose and nothing else.' },
]

const plans = [
  { name: 'Personal', price: '$0', note: 'For one person getting started.', items: ['Unlimited notes', 'Search and links', 'Two devices'] },
  { name: 'Pro', price: '$8', note: 'For people who live in their notes.', items: ['Everything in Personal', 'Unlimited devices', 'Plain-words search', 'Version history'], featured: true },
  { name: 'Team', price: '$14', note: 'Per member, for small teams.', items: ['Everything in Pro', 'Shared spaces', 'Roles and sign-in', 'Priority help'] },
]

const faqs = [
  { q: 'Is this a real product?', a: 'No: it’s a Next.js starter. Change the words in app/page.tsx, the colours in app/globals.css, and deploy again.' },
  { q: 'What runs on the server?', a: 'This page is built once and served as a static file. The panel above calls app/api/hello, a server function that runs on every request.' },
  { q: 'How do I add a page?', a: 'Make a folder in app/ with a page.tsx in it: app/about/page.tsx is served at /about.' },
]

export default function Home() {
  return (
    <>
      <header className="nav">
        <div className="wrap nav-inner">
          <a href="#" className="brand">
            <span className="mark" aria-hidden />
            Lumen
          </a>
          <nav>
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <a className="button small" href="#pricing">
            Get started
          </a>
        </div>
      </header>

      <main>
        <section className="hero wrap">
          <p className="eyebrow">New · Lumen 2.0 is here</p>
          <h1>
            Notes that <em>write themselves</em> into a second brain.
          </h1>
          <p className="lead">Capture a thought in a second, find it again in one. Lumen links what you write, so your ideas build on each other instead of piling up.</p>
          <div className="actions">
            <a className="button" href="#pricing">
              Start free
            </a>
            <a className="button ghost" href="#features">
              See how it works
            </a>
          </div>
          <div className="hero-card">
            <div className="window">
              <div className="window-bar">
                <span />
                <span />
                <span />
              </div>
              <div className="window-body">
                <aside>
                  <p className="muted">Today</p>
                  <p className="active">Launch plan</p>
                  <p>Pricing ideas</p>
                  <p>Interview notes</p>
                  <p className="muted">Earlier</p>
                  <p>Reading list</p>
                </aside>
                <article>
                  <h3>Launch plan</h3>
                  <p>Ship the beta to the waitlist on Monday. Pricing stays at $8 for the first year.</p>
                  <div className="chips">
                    <span>↳ Pricing ideas</span>
                    <span>↳ Interview notes</span>
                  </div>
                </article>
              </div>
            </div>
            <Ping />
          </div>
        </section>

        <section id="features" className="wrap section">
          <h2>Everything a note should do, and nothing it shouldn’t.</h2>
          <div className="grid">
            {features.map((f, i) => (
              <div key={f.title} className="feature">
                <span className="num">{String(i + 1).padStart(2, '0')}</span>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="quote wrap">
          <blockquote>
            “I stopped losing ideas the week I switched. Lumen is the first notes app that feels like it’s thinking with me.”
            <footer>Ada Moreno, product designer</footer>
          </blockquote>
        </section>

        <section id="pricing" className="wrap section">
          <h2>Simple pricing.</h2>
          <div className="plans">
            {plans.map((p) => (
              <div key={p.name} className={`plan ${p.featured ? 'featured' : ''}`}>
                <h3>{p.name}</h3>
                <p className="price">
                  {p.price}
                  <span>/month</span>
                </p>
                <p className="muted">{p.note}</p>
                <ul>
                  {p.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <a className={`button ${p.featured ? '' : 'ghost'}`} href="#">
                  Choose {p.name}
                </a>
              </div>
            ))}
          </div>
        </section>

        <section id="faq" className="wrap section narrow">
          <h2>Questions</h2>
          {faqs.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </section>
      </main>

      <footer className="foot wrap">
        <span>© {new Date().getFullYear()} Lumen</span>
        <span className="muted">Built with Next.js</span>
      </footer>
    </>
  )
}
