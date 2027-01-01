/** What an open guided lab lets the figures show. */
export type LabScene = {
  /** The prediction is still open, so the curve that answers it stays hidden. */
  covered: boolean;
  /** The phase asks for the contacts on the limb. */
  marksContacts: boolean;
  /** The lesson follows the planet through a whole orbit. */
  wholeOrbit: boolean;
};
