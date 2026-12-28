import { appearanceFor, type Appearance } from '../../../../shared/domain/office/appearance'
import { Portrait } from './Portrait'

// Staff without a saved look are drawn from the same default appearance as
// their 3D figure, so the avatar and the office always agree.
export default function Avatar({
  look,
  appearance,
  size = 42,
}: {
  look: number
  appearance?: Appearance
  size?: number
}) {
  return <Portrait value={appearance ?? appearanceFor(look)} size={size} />
}
