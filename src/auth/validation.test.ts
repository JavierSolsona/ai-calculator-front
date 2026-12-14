import { describe, it, expect } from 'vitest'
import {
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  NAME_MIN_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateLogin,
  validateRegister,
} from './validation'

const VALID = { name: 'Ada', email: 'ada@example.com', password: 'x'.repeat(16) }

/** An email of exactly `length` characters. */
function emailOfLength(length: number): string {
  const domain = '@example.com'
  return 'a'.repeat(length - domain.length) + domain
}

describe('validateRegister', () => {
  it('accepts valid input', () => {
    expect(validateRegister(VALID)).toEqual({})
  })

  it('uses the same limits as the backend', () => {
    expect([NAME_MIN_LENGTH, NAME_MAX_LENGTH, EMAIL_MAX_LENGTH, PASSWORD_MIN_LENGTH]).toEqual([
      3, 150, 50, 16,
    ])
  })

  it.each([
    ['', 'Name is required.'],
    ['   ', 'Name is required.'],
    ['ab', 'Name must be at least 3 characters.'],
    ['  ab  ', 'Name must be at least 3 characters.'],
    ['a'.repeat(151), 'Name must be at most 150 characters.'],
  ])('rejects name %j', (name, message) => {
    expect(validateRegister({ ...VALID, name })).toEqual({ name: message })
  })

  it.each(['abc', '  abc  ', 'a'.repeat(150)])('accepts name %j', (name) => {
    expect(validateRegister({ ...VALID, name }).name).toBeUndefined()
  })

  it.each([
    ['', 'Email is required.'],
    ['not-an-email', 'Enter a valid email address.'],
    ['a@b', 'Enter a valid email address.'],
    ['a b@example.com', 'Enter a valid email address.'],
    [emailOfLength(51), 'Email must be at most 50 characters.'],
  ])('rejects email %j', (email, message) => {
    expect(validateRegister({ ...VALID, email })).toEqual({ email: message })
  })

  it.each([emailOfLength(50), ' ada@example.com ', 'first.last+tag@mail.example.org'])(
    'accepts email %j',
    (email) => {
      expect(validateRegister({ ...VALID, email }).email).toBeUndefined()
    },
  )

  it.each([
    ['', 'Password is required.'],
    ['x'.repeat(15), 'Password must be at least 16 characters.'],
    [' '.repeat(15), 'Password must be at least 16 characters.'],
  ])('rejects password %j', (password, message) => {
    expect(validateRegister({ ...VALID, password })).toEqual({ password: message })
  })

  it('does not trim the password', () => {
    expect(validateRegister({ ...VALID, password: ` ${'x'.repeat(14)} ` }).password).toBeUndefined()
  })

  // The backend counts characters (Python len), not UTF-16 code units: an emoji is 1.
  describe('counts characters outside the BMP as one, like the backend', () => {
    const EMOJI = '😀'

    it('rejects a 2-character name with an astral character', () => {
      expect(validateRegister({ ...VALID, name: `a${EMOJI}` }).name).toBe(
        'Name must be at least 3 characters.',
      )
    })

    it('accepts 150 emoji as a name and rejects 151', () => {
      expect(validateRegister({ ...VALID, name: EMOJI.repeat(150) }).name).toBeUndefined()
      expect(validateRegister({ ...VALID, name: EMOJI.repeat(151) }).name).toBe(
        'Name must be at most 150 characters.',
      )
    })

    it('rejects 15 emoji as a password and accepts 16', () => {
      expect(validateRegister({ ...VALID, password: EMOJI.repeat(15) }).password).toBe(
        'Password must be at least 16 characters.',
      )
      expect(validateRegister({ ...VALID, password: EMOJI.repeat(16) }).password).toBeUndefined()
    })

    it('accepts a 50-character email containing an astral character', () => {
      // 1 emoji + 37 'a' + '@example.com' (12) = 50 characters, 51 UTF-16 code units.
      const email = `${EMOJI}${'a'.repeat(37)}@example.com`
      expect(email.length).toBe(51)
      expect(validateRegister({ ...VALID, email }).email).toBeUndefined()
      expect(validateRegister({ ...VALID, email: `a${email}` }).email).toBe(
        'Email must be at most 50 characters.',
      )
    })
  })

  it('reports every invalid field at once', () => {
    expect(Object.keys(validateRegister({ name: '', email: '', password: '' }))).toEqual([
      'name',
      'email',
      'password',
    ])
  })
})

describe('validateLogin', () => {
  it('needs a valid email and any password', () => {
    expect(validateLogin({ email: 'ada@example.com', password: 'x' })).toEqual({})
    expect(validateLogin({ email: '', password: '' })).toEqual({
      email: 'Email is required.',
      password: 'Password is required.',
    })
    expect(validateLogin({ email: 'nope', password: 'x' })).toEqual({
      email: 'Enter a valid email address.',
    })
  })

  it('has no length rules (does not reveal the policy)', () => {
    expect(validateLogin({ email: emailOfLength(60), password: 'short' })).toEqual({})
  })
})
