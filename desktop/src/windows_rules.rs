// Explorer may finish displaying an earlier balloon after the next poll.
// Never reinterpret that click as "latest".
#[derive(Default)]
pub struct Notices {
    seen: String,
    active: Option<String>,
    queued: Option<String>,
}

impl Notices {
    pub fn observe(&mut self, token: &str, enabled: bool) {
        if !enabled || token.is_empty() {
            self.queued = None;
        } else if self.seen != token {
            self.queued = Some(token.to_owned());
        }
        self.seen = token.to_owned();
    }

    pub fn begin(&mut self) -> bool {
        if self.active.is_some() {
            return false;
        }
        self.active = self.queued.take();
        self.active.is_some()
    }

    pub fn mute(&mut self) {
        self.queued = None;
        self.active = None;
    }

    pub fn finish(&mut self) -> Option<String> {
        self.active.take()
    }
}

pub fn markdown(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let stem = lower.split('.').next().unwrap_or_default().trim_end();
    crate::system::validated_name(&lower)
        && !stem.is_empty()
        && !matches!(stem, "nul" | "prn" | "con" | "aux" | "conin$" | "conout$")
        && !["com", "lpt"].iter().any(|base| {
            stem.strip_prefix(base)
                .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queued_click_keeps_original_and_muted_changes_stay_muted() {
        let mut n = Notices::default();
        n.observe("a", true);
        assert!(n.begin());
        n.observe("b", true);
        n.observe("c", true);
        assert!(!n.begin());
        assert_eq!(n.finish().as_deref(), Some("a"));
        assert!(n.begin());
        assert_eq!(n.finish().as_deref(), Some("c"));
        n.observe("c", true);
        assert!(!n.begin());
        n.observe("d", false);
        n.observe("d", true);
        assert!(!n.begin());
        n.observe("e", true);
        assert!(n.begin());
        n.mute();
        assert!(n.finish().is_none());
        n.observe("e", true);
        assert!(!n.begin());
        n.observe("f", true);
        n.observe("", true);
        assert!(!n.begin());
    }

    #[test]
    fn windows_device_names_and_alternate_streams_are_not_files() {
        for name in [
            "NUL.md",
            "con .draft.md",
            "LPT¹.md",
            "a:stream.md",
            "cOm9.md",
            "prn.md",
            "a.md.exe",
        ] {
            assert!(!markdown(name));
        }
        assert!(markdown("工作 稿件 V2.MD"));
        assert!(markdown("company.md"));
    }
}
