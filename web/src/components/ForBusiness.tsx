import { CONTACT_URL } from './Legal'

/** Public page for campgrounds, attractions and roadside businesses (…/#/business). */
export function ForBusiness({ onStart }: { onStart: () => void }) {
  return (
    <article className="card for-business stack">
      <p className="eyebrow">Stopover for businesses</p>
      <h1>Be the stop RVers plan for.</h1>
      <p className="lede">
        Stopover travelers save places they pass on the highway and pull them up again when they plan the next trip.
        Claim your listing so the people who already noticed you know you fit their rig, and give them a reason to stop.
      </p>
      <div className="row wrap">
        <button className="btn primary" onClick={onStart}>Claim your business free</button>
        <a className="btn" href={CONTACT_URL} target="_blank" rel="noreferrer">Ask a question</a>
      </div>

      <h2>What a verified listing shows travelers</h2>
      <ul className="benefits">
        <li><strong>✓ Verified badge</strong> on your place, so travelers know the details come from you.</li>
        <li><strong>RV facts</strong> drivers care about: longest rig you fit, big-rig parking, hookups, pets.</li>
        <li><strong>Your offer</strong>, like “10% off a night for Stopover travelers”.</li>
        <li><strong>Website and phone</strong>, one tap away.</li>
        <li><strong>Replies to reviews</strong>, so you can thank guests and answer concerns in public.</li>
      </ul>

      <h2>What you see</h2>
      <p>
        A simple dashboard: how many travelers saved your place, plan to visit, are there now, and reviewed it.
        Totals only, never who. Stopover never sells or shares traveler data.
      </p>

      <h2>Featured along the route</h2>
      <p>
        Featured businesses appear in the trip planner for travelers whose route passes within the detour distance they chose,
        labelled <em>Sponsored</em>. It’s the moment a traveler decides where to stop, not a banner ad.
      </p>
      <p className="muted small">
        We’re taking a small number of founding partners now. <a href={CONTACT_URL} target="_blank" rel="noreferrer">Get in touch</a> for pricing.
      </p>

      <h2>How to claim</h2>
      <ol className="steps">
        <li>Create a free Stopover account.</li>
        <li>Find your business on the map (search for it, then save it), open it and tap <strong>Claim it</strong>.</li>
        <li>We verify you, usually by calling the phone number publicly listed for the business.</li>
        <li>Add your RV details and offer under Account → My business.</li>
      </ol>
      <button className="btn primary" onClick={onStart}>Get started</button>
    </article>
  )
}
