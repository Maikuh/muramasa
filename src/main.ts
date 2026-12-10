import { mount } from 'svelte'
import App from './App.svelte'
import './styles.css'

const target = document.getElementById('app')!
// GitHub Pages cannot send frame-ancestors, so a framed copy refuses to run rather than expose amp writes.
if (window.top === window.self) mount(App, { target })
else {
  const link = Object.assign(document.createElement('a'), {
    href: window.location.href,
    target: '_blank',
    rel: 'noopener noreferrer',
    textContent: 'Open Muramasa in its own tab',
  })
  target.append(link)
}
