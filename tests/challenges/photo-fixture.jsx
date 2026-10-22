import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import CompletionForm from '../../src/challenges/CompletionForm.jsx';
import '../../src/index.css';
import '../../src/challenges/challenges.css';
function Fixture() {
  const [open, setOpen] = useState(true);
  return <div className="ch-page"><button onClick={() => setOpen(true)}>Open photo form</button>{open && <CompletionForm quest={{ id: 'photo', requirement: 'Walk', surge: 'Walk extra', proof: 'photo' }} today="2026-10-14" busy={false} submit={async input => { window.savedPhoto = input.proof.image; }} onClose={() => setOpen(false)}/>}</div>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
