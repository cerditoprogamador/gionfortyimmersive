import Lenis from 'lenis'
import gsap from 'gsap'
import ScrollTrigger from 'gsap/ScrollTrigger'
import { MontfortScene } from './webgl.js'

gsap.registerPlugin(ScrollTrigger)

// ─── LENIS SMOOTH SCROLL ───────────────────────────────────────
const lenis = new Lenis({
  duration: 1.4,
  easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
  orientation: 'vertical',
  smoothWheel: true,
})

lenis.on('scroll', ScrollTrigger.update)

gsap.ticker.add((time) => lenis.raf(time * 1000))
gsap.ticker.lagSmoothing(0)

// ─── WEBGL SCENE ──────────────────────────────────────────────
const canvas = document.getElementById('webgl-canvas')
const scene = new MontfortScene(canvas)

// Feed scroll progress to the 3D scene
lenis.on('scroll', ({ progress }) => {
  scene.setScrollProgress(progress)
})

// ─── CURSOR ───────────────────────────────────────────────────
const cursor = document.getElementById('cursor')
const cursorPos = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
let mouseX = cursorPos.x
let mouseY = cursorPos.y

window.addEventListener('mousemove', (e) => {
  mouseX = e.clientX
  mouseY = e.clientY
  cursor.classList.add('visible')
})

gsap.ticker.add(() => {
  cursorPos.x += (mouseX - cursorPos.x) * 0.12
  cursorPos.y += (mouseY - cursorPos.y) * 0.12
  cursor.style.transform = `translate(${cursorPos.x}px, ${cursorPos.y}px) translate(-50%, -50%)`
})

// Cursor expand on hover
document.querySelectorAll('a, button').forEach((el) => {
  el.addEventListener('mouseenter', () => {
    gsap.to('.cursor-circle', { scale: 2.2, duration: 0.3 })
  })
  el.addEventListener('mouseleave', () => {
    gsap.to('.cursor-circle', { scale: 1, duration: 0.3 })
  })
})

// ─── MENU ─────────────────────────────────────────────────────
const menu    = document.getElementById('menu')
const menuBtn = document.getElementById('menuBtn')
const menuClose = document.getElementById('menuClose')

function openMenu() {
  menu.classList.add('is-open')
  lenis.stop()
}

function closeMenu() {
  menu.classList.remove('is-open')
  lenis.start()
}

menuBtn.addEventListener('click', openMenu)
menuClose.addEventListener('click', closeMenu)

document.querySelectorAll('.menu-nav-link').forEach((link) => {
  link.addEventListener('click', closeMenu)
})

// ─── CHAPTERS NAVIGATION ──────────────────────────────────────
const chaptersNav = document.getElementById('chaptersNav')
const chapters = document.querySelectorAll('.chapter-wrapper')

function initChapters() {
  const sections = document.querySelectorAll('[data-chapter]')

  // Show chapters nav after hero
  ScrollTrigger.create({
    trigger: '#WhoWeAre',
    start: 'top 80%',
    onEnter: () => chaptersNav.classList.add('visible'),
    onLeaveBack: () => chaptersNav.classList.remove('visible'),
  })

  sections.forEach((section, i) => {
    const key = section.dataset.chapter
    const wrapper = document.querySelector(`[data-chapter-key="${key}"]`)
    if (!wrapper) return

    const whiteBar = wrapper.querySelector('.progress-bar.white-part')

    ScrollTrigger.create({
      trigger: section,
      start: 'top 85%',
      end: 'bottom 85%',
      onEnter: () => {
        chapters.forEach(c => c.classList.remove('active'))
        wrapper.classList.add('active')
      },
      onEnterBack: () => {
        chapters.forEach(c => c.classList.remove('active'))
        wrapper.classList.add('active')
      },
      onUpdate: (self) => {
        if (whiteBar) gsap.set(whiteBar, { scaleY: self.progress, transformOrigin: 'top center' })
      },
    })
  })

  // Chapter link click → scroll to section
  chapters.forEach((wrapper) => {
    wrapper.querySelector('.chapter-link').addEventListener('click', () => {
      const key = wrapper.dataset.chapterKey
      const target = document.querySelector(`[data-chapter="${key}"]`)
      if (target) lenis.scrollTo(target, { duration: 1.8 })
    })
  })
}

// ─── SOLUTIONS TAB SWITCHER ───────────────────────────────────
function initSolutions() {
  const navItems = document.querySelectorAll('.navigation-item')
  const contentItems = document.querySelectorAll('.content-item')

  function switchTo(idx) {
    navItems.forEach(n => n.classList.remove('active'))
    contentItems.forEach(c => {
      c.classList.remove('active')
      c.style.display = 'none'
    })
    navItems[idx].classList.add('active')
    contentItems[idx].classList.add('active')
    contentItems[idx].style.display = 'flex'

    // Animate content in
    gsap.fromTo(contentItems[idx],
      { opacity: 0, y: 16 },
      { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' }
    )

    const lines = contentItems[idx].querySelectorAll('p div')
    gsap.fromTo(lines,
      { y: '0.4em', opacity: 0 },
      { y: 0, opacity: 1, duration: 1, ease: 'power2.out', stagger: { each: 0.12 }, delay: 0.15 }
    )
  }

  // Init first
  contentItems.forEach((c, i) => { c.style.display = i === 0 ? 'flex' : 'none' })

  navItems.forEach((item, i) => {
    item.addEventListener('click', () => switchTo(i))
  })
}

// ─── SPACED TITLE ANIMATION ───────────────────────────────────
function initSpacedTitles() {
  const titles = document.querySelectorAll('.js-spaced-title')

  titles.forEach((title) => {
    // Start with wide letter-spacing, animate to normal on scroll
    gsap.set(title, { letterSpacing: '0.45em', wordSpacing: '0.6em', opacity: 0 })

    ScrollTrigger.create({
      trigger: title,
      start: 'top 80%',
      end: 'top 30%',
      scrub: 1.5,
      onEnter: () => gsap.to(title, { opacity: 1, duration: 0.6 }),
      onUpdate: (self) => {
        const ls = gsap.utils.interpolate(0.45, 0.08, self.progress)
        const ws = gsap.utils.interpolate(0.6, 0.08, self.progress)
        title.style.letterSpacing = `${ls}em`
        title.style.wordSpacing   = `${ws}em`
      },
    })
  })
}

// ─── SECTION LABEL REVEALS ────────────────────────────────────
function initRevealItems() {
  const items = document.querySelectorAll('.reveal-item')

  items.forEach((item, i) => {
    ScrollTrigger.create({
      trigger: item,
      start: 'top 88%',
      onEnter: () => {
        gsap.to(item, {
          opacity: 1,
          y: 0,
          duration: 0.9,
          ease: 'power2.out',
          delay: (i % 3) * 0.12,
        })
        item.classList.add('is-visible')
      },
    })
  })
}

// ─── SECTION LABELS ───────────────────────────────────────────
function initSectionLabels() {
  document.querySelectorAll('.section-label').forEach((label) => {
    const line = label.querySelector('.label-line')
    const text = label.querySelector('.label-text')
    const num  = label.querySelector('.label-number')

    gsap.set([line, text, num], { opacity: 0 })

    ScrollTrigger.create({
      trigger: label,
      start: 'top 85%',
      onEnter: () => {
        gsap.timeline()
          .to(num,  { opacity: 1, duration: 0.4 })
          .to(line, { opacity: 1, scaleX: 1, duration: 0.6, ease: 'power2.out' }, '-=0.2')
          .to(text, { opacity: 1, duration: 0.4 }, '-=0.3')
      },
    })
  })
}

// ─── HEADER THEME SWITCH ──────────────────────────────────────
function initHeaderTheme() {
  const header = document.getElementById('header')

  // Sections with light theme flip the header
  document.querySelectorAll('[data-theme-chapters="light"]').forEach((section) => {
    ScrollTrigger.create({
      trigger: section,
      start: 'top top+=80',
      end: 'bottom top+=80',
      onEnter: () => header.setAttribute('data-theme', 'light'),
      onLeave: () => header.setAttribute('data-theme', 'dark'),
      onEnterBack: () => header.setAttribute('data-theme', 'light'),
      onLeaveBack: () => header.setAttribute('data-theme', 'dark'),
    })
  })
}

// ─── HERO DIVISION CYCLE ──────────────────────────────────────
function initHeroDivisions() {
  const items = document.querySelectorAll('.division-item')
  let current = 0

  setInterval(() => {
    items[current].classList.remove('active')
    current = (current + 1) % items.length
    items[current].classList.add('active')
  }, 2400)
}

// ─── FOOTER REVEAL ────────────────────────────────────────────
function initFooter() {
  const footer = document.querySelector('.footer')
  if (!footer) return

  gsap.from('.footer-logo', {
    scrollTrigger: { trigger: footer, start: 'top 80%' },
    opacity: 0, y: 40, duration: 1.2, ease: 'power2.out',
  })

  gsap.from('.footer-office', {
    scrollTrigger: { trigger: footer, start: 'top 80%' },
    opacity: 0, y: 30, duration: 0.9, ease: 'power2.out',
    stagger: 0.12, delay: 0.2,
  })
}

// ─── INIT ─────────────────────────────────────────────────────
window.addEventListener('load', () => {
  document.body.classList.add('loaded')
  initChapters()
  initSolutions()
  initSpacedTitles()
  initRevealItems()
  initSectionLabels()
  initHeaderTheme()
  initHeroDivisions()
  initFooter()
  ScrollTrigger.refresh()
})
