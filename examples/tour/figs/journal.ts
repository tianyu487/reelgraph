import { diagram, panelLabels } from 'reelgraph/diagram';
import { figure1 } from '../../showcase/figs/figure1';

/**
 * Chapter 7: the paper figure of examples/showcase for Cell. figure1CellDraft only changes the preset and the
 * panel letters, and the export check then reports what Cell's rules do not allow (183 mm wide; 5 pt text).
 * figure1Cell is the corrected version: 174 mm wide, the 5 pt notes at 6 pt; the layout reflows by itself.
 */
const letters = panelLabels({ of: ['axA', 'axB', 'axC', 'axD'], format: 'A' });

export const figure1CellDraft = diagram({
  ...figure1,
  label: 'Figure 1（Cell，改版式前）',
  preset: 'cell-double',
  objects: { ...figure1.objects, letters },
});

export const figure1Cell = diagram({
  ...figure1,
  label: 'Figure 1（Cell）',
  preset: 'cell-double',
  size: { width: 174, height: 124, unit: 'mm' },
  objects: {
    ...figure1.objects,
    letters,
    noteD: { ...figure1.objects!.noteD, size: 6 } as never,
    caption: { ...figure1.objects!.caption, size: 6 } as never,
  },
});
